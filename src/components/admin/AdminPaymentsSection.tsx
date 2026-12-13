import React, { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Edit3,
  Plus,
  Save,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { db } from '@/lib/firebase';
import { useAppConfig } from '@/contexts/AppConfigContext';
import { useAuth } from '@/contexts/AuthContext';
import type {
  PaymentMethodItem,
  PaymentMethodType,
  PaymentRequestItem,
  PaymentsConfig,
  SubscriptionPlanItem,
} from '@/types/siltv';

const METHOD_TYPE_LABELS: Record<PaymentMethodType, string> = {
  stripe: 'Plată cu cardul',
  paypal: 'PayPal',
  revolut: 'Revolut',
  bank: 'Transfer bancar',
  crypto: 'Crypto',
  custom: 'Personalizat',
};

const EMPTY_METHOD: Omit<PaymentMethodItem, 'id' | 'order'> = {
  type: 'stripe',
  name: '',
  description: '',
  paymentUrl: '',
  accountDetails: '',
  priceLabel: '',
  enabled: true,
};

const EMPTY_PLAN: Omit<SubscriptionPlanItem, 'id'> = {
  name: '',
  price: '5 EUR',
  amountCents: 500,
  durationDays: 30,
  description: '',
  stripeLink: '',
  paypalLink: '',
  highlighted: false,
  enabled: true,
};

export const AdminPaymentsSection: React.FC = () => {
  const { paymentsConfig, savePaymentsConfig } = useAppConfig();
  const { getIdToken } = useAuth();

  const [draft, setDraft] = useState<PaymentsConfig>(paymentsConfig);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [newMethod, setNewMethod] = useState(EMPTY_METHOD);
  const [editingMethodId, setEditingMethodId] = useState<string | null>(null);
  const [showAddMethod, setShowAddMethod] = useState(false);

  const [newPlan, setNewPlan] = useState(EMPTY_PLAN);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [showAddPlan, setShowAddPlan] = useState(false);

  const [requests, setRequests] = useState<PaymentRequestItem[]>([]);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  useEffect(() => {
    setDraft(paymentsConfig);
  }, [paymentsConfig]);

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'paymentRequests'),
      (snap) => {
        const list: PaymentRequestItem[] = [];
        snap.forEach((d) => list.push(d.data() as PaymentRequestItem));
        list.sort((a, b) => {
          const aT = (a.createdAt as { toMillis?: () => number })?.toMillis?.() || 0;
          const bT = (b.createdAt as { toMillis?: () => number })?.toMillis?.() || 0;
          return bT - aT;
        });
        setRequests(list);
      },
      () => {}
    );
    return () => unsub();
  }, []);

  const persistConfig = async (next: PaymentsConfig, successMsg: string) => {
    setSaving(true);
    setFeedback(null);
    try {
      await savePaymentsConfig(next);
      setDraft(next);
      setFeedback({ ok: true, text: successMsg });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Nu s-a putut salva configurația de plăți.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned: PaymentsConfig = {
      ...draft,
      previewSeconds: Math.max(5, Math.min(300, Number(draft.previewSeconds || 20))),
    };
    await persistConfig(cleaned, 'Setările de plăți și durata de test au fost salvate live.');
  };

  const handleSaveMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMethod.name.trim()) {
      setFeedback({ ok: false, text: 'Introdu numele metodei de plată.' });
      return;
    }
    const cleanUrl = (newMethod.paymentUrl || '').trim();
    if (cleanUrl && !/^https:\/\//i.test(cleanUrl)) {
      setFeedback({ ok: false, text: 'Linkul de plată trebuie să înceapă cu https://' });
      return;
    }

    let nextMethods: PaymentMethodItem[];
    if (editingMethodId) {
      nextMethods = draft.methods.map((m) =>
        m.id === editingMethodId
          ? {
              ...m,
              type: 'stripe',
              name: newMethod.name.trim(),
              description: newMethod.description.trim(),
              paymentUrl: cleanUrl,
              accountDetails: (newMethod.accountDetails || '').trim(),
              priceLabel: (newMethod.priceLabel || '').trim(),
              enabled: newMethod.enabled,
            }
          : m
      );
    } else {
      const created: PaymentMethodItem = {
        id: `method_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: 'stripe',
        name: newMethod.name.trim(),
        description: newMethod.description.trim(),
        paymentUrl: cleanUrl,
        accountDetails: (newMethod.accountDetails || '').trim(),
        priceLabel: (newMethod.priceLabel || '').trim(),
        enabled: newMethod.enabled,
        order: draft.methods.length,
      };
      nextMethods = [...draft.methods, created];
    }

    await persistConfig(
      { ...draft, methods: nextMethods },
      editingMethodId ? 'Metoda de plată a fost actualizată.' : 'Metoda de plată a fost adăugată.'
    );
    setNewMethod(EMPTY_METHOD);
    setEditingMethodId(null);
    setShowAddMethod(false);
  };

  const handleDeleteMethod = async (methodId: string) => {
    const nextMethods = draft.methods.filter((m) => m.id !== methodId);
    await persistConfig({ ...draft, methods: nextMethods }, 'Metoda de plată a fost ștearsă.');
  };

  const handleToggleMethod = async (methodId: string) => {
    const nextMethods = draft.methods.map((m) =>
      m.id === methodId ? { ...m, enabled: !m.enabled } : m
    );
    await persistConfig({ ...draft, methods: nextMethods }, 'Statusul metodei de plată a fost actualizat.');
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlan.name.trim() || !newPlan.price.trim()) {
      setFeedback({ ok: false, text: 'Completează numele și prețul planului.' });
      return;
    }
    const cleanStripe = (newPlan.stripeLink || '').trim();
    const cleanPaypal = (newPlan.paypalLink || '').trim();
    if ((cleanStripe && !/^https:\/\//i.test(cleanStripe)) || (cleanPaypal && !/^https:\/\//i.test(cleanPaypal))) {
      setFeedback({ ok: false, text: 'Linkurile Stripe și PayPal trebuie să înceapă cu https://' });
      return;
    }

    let nextPlans: SubscriptionPlanItem[];
    if (editingPlanId) {
      nextPlans = draft.plans.map((p) =>
        p.id === editingPlanId
          ? {
              ...p,
              name: newPlan.name.trim(),
              price: newPlan.price.trim(),
              amountCents: Math.max(0, Number(newPlan.amountCents || 0)),
              durationDays: Math.max(1, Number(newPlan.durationDays || 30)),
              description: (newPlan.description || '').trim(),
              stripeLink: cleanStripe,
              paypalLink: cleanPaypal,
              highlighted: Boolean(newPlan.highlighted),
              enabled: newPlan.enabled,
            }
          : p
      );
    } else {
      const created: SubscriptionPlanItem = {
        id: `plan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: newPlan.name.trim(),
        price: newPlan.price.trim(),
        amountCents: Math.max(0, Number(newPlan.amountCents || 0)),
        durationDays: Math.max(1, Number(newPlan.durationDays || 30)),
        description: (newPlan.description || '').trim(),
        stripeLink: cleanStripe,
        paypalLink: cleanPaypal,
        highlighted: Boolean(newPlan.highlighted),
        enabled: newPlan.enabled,
      };
      nextPlans = [...draft.plans, created];
    }

    await persistConfig(
      { ...draft, plans: nextPlans },
      editingPlanId ? 'Planul de abonament a fost actualizat.' : 'Planul de abonament a fost adăugat.'
    );
    setNewPlan(EMPTY_PLAN);
    setEditingPlanId(null);
    setShowAddPlan(false);
  };

  const handleDeletePlan = async (planId: string) => {
    const nextPlans = draft.plans.filter((p) => p.id !== planId);
    await persistConfig({ ...draft, plans: nextPlans }, 'Planul de abonament a fost șters.');
  };

  const handleRequestAction = async (
    req: PaymentRequestItem,
    decision: 'approve' | 'reject',
    durationDays?: number
  ) => {
    setActionBusyId(req.id);
    setFeedback(null);
    try {
      if (decision === 'approve') {
        const token = await getIdToken();
        const res = await fetch('/api/admin/users/action', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            action: 'activate',
            uids: [req.uid],
            payload: durationDays ? { durationDays } : { clearExpiry: true },
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Nu s-a putut activa utilizatorul.');
        }
        await updateDoc(doc(db, 'paymentRequests', req.id), {
          status: 'approved',
          updatedAt: serverTimestamp(),
        });
        setFeedback({
          ok: true,
          text:
            data.emailNote ||
            `Contul ${req.email} a fost activat ${durationDays ? `pentru +${durationDays} zile` : 'nelimitat'}.`,
        });
      } else {
        await updateDoc(doc(db, 'paymentRequests', req.id), {
          status: 'rejected',
          updatedAt: serverTimestamp(),
        });
        setFeedback({ ok: true, text: `Cererea de plată pentru ${req.email} a fost respinsă.` });
      }
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Eroare la procesarea cererii.',
      });
    } finally {
      setActionBusyId(null);
    }
  };

  const handleDeleteRequest = async (reqId: string) => {
    await deleteDoc(doc(db, 'paymentRequests', reqId)).catch(() => {});
  };

  const pendingCount = requests.filter((r) => r.status === 'pending').length;

  return (
    <div className="space-y-6 text-xs">
      {feedback && (
        <div
          className={`p-3.5 rounded-2xl border flex items-center gap-2 ${
            feedback.ok
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-300'
          }`}
        >
          {feedback.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 1. General Preview & Payment Settings */}
      <form
        onSubmit={handleSaveGeneral}
        className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="text-base font-semibold">Limită test gratuit (20s) și setări generale plăți</h2>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] text-[#090C12] font-semibold disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Se salvează...' : 'Salvează setările'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-[var(--text-secondary)] mb-1">
              Durată test gratuit per canal (secunde)
            </label>
            <input
              type="number"
              min={5}
              max={300}
              value={draft.previewSeconds}
              onChange={(e) => setDraft({ ...draft, previewSeconds: Number(e.target.value) || 20 })}
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[var(--text-secondary)] mb-1">Monedă (ex: EUR, RON)</label>
            <input
              type="text"
              maxLength={6}
              value={draft.currency}
              onChange={(e) => setDraft({ ...draft, currency: e.target.value.toUpperCase() })}
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
            />
          </div>
          <div>
            <label className="block text-[var(--text-secondary)] mb-1">Etichetă preț implicit</label>
            <input
              type="text"
              value={draft.defaultPriceLabel}
              onChange={(e) => setDraft({ ...draft, defaultPriceLabel: e.target.value })}
              placeholder="5 EUR / lună"
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-[var(--text-secondary)] mb-1">
              Notă de activare afișată utilizatorilor în fereastra de plată
            </label>
            <textarea
              rows={2}
              value={draft.activationNote}
              onChange={(e) => setDraft({ ...draft, activationNote: e.target.value })}
              className="w-full p-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
            />
          </div>
        </div>
      </form>

      {/* 2. Payment Methods CRUD (Stripe, PayPal, + Add/Edit/Delete) */}
      <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-[var(--accent)]" />
            <div>
              <h2 className="text-base font-semibold">Metode de plată ({draft.methods.length})</h2>
              <p className="text-[var(--text-secondary)]">
                Adaugă, editează, activează/dezactivează sau șterge metodele de plată cu cardul (Visa / Mastercard).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingMethodId(null);
              setNewMethod(EMPTY_METHOD);
              setShowAddMethod((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent)] text-[#090C12] font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
            Adaugă metodă de plată
          </button>
        </div>

        {showAddMethod && (
          <form
            onSubmit={handleSaveMethod}
            className="p-4 rounded-xl bg-[var(--bg-card)] border border-[var(--accent)]/40 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                {editingMethodId ? 'Editează metoda de plată' : 'Metodă nouă de plată'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowAddMethod(false);
                  setEditingMethodId(null);
                }}
                aria-label="Închide formularul"
                className="p-1 text-[var(--text-secondary)] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[var(--text-secondary)] mb-1">Tip metodă</label>
                <select
                  value="stripe"
                  onChange={() => setNewMethod({ ...newMethod, type: 'stripe' })}
                  className="w-full h-9 px-2.5 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
                >
                  <option value="stripe">Plată cu cardul (Visa / Mastercard)</option>
                </select>
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] mb-1">Nume afișat</label>
                <input
                  type="text"
                  required
                  value={newMethod.name}
                  onChange={(e) => setNewMethod({ ...newMethod, name: e.target.value })}
                  placeholder="ex: Plată cu cardul (Visa / Mastercard)"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
                />
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] mb-1">Preț etichetă (opțional)</label>
                <input
                  type="text"
                  value={newMethod.priceLabel || ''}
                  onChange={(e) => setNewMethod({ ...newMethod, priceLabel: e.target.value })}
                  placeholder="5 EUR / lună"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[var(--text-secondary)] mb-1">Descriere scurtă</label>
                <input
                  type="text"
                  value={newMethod.description}
                  onChange={(e) => setNewMethod({ ...newMethod, description: e.target.value })}
                  placeholder="Plată securizată cu cardul prin Stripe..."
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[var(--text-secondary)] mb-1">
                  Link direct de plată cu cardul (https://...)
                </label>
                <input
                  type="url"
                  value={newMethod.paymentUrl || ''}
                  onChange={(e) => setNewMethod({ ...newMethod, paymentUrl: e.target.value })}
                  placeholder="https://..."
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[var(--text-secondary)] mb-1">
                  Instrucțiuni pentru plata cu cardul
                </label>
                <textarea
                  rows={2}
                  value={newMethod.accountDetails || ''}
                  onChange={(e) => setNewMethod({ ...newMethod, accountDetails: e.target.value })}
                  placeholder="Instrucțiuni afișate utilizatorului pentru plata cu cardul..."
                  className="w-full p-2.5 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={newMethod.enabled}
                  onChange={(e) => setNewMethod({ ...newMethod, enabled: e.target.checked })}
                />
                <span>Metodă activă (vizibilă pentru utilizatori)</span>
              </label>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-xl bg-[var(--accent)] text-[#090C12] font-semibold disabled:opacity-50"
              >
                {editingMethodId ? 'Actualizează metoda' : 'Salvează metoda'}
              </button>
            </div>
          </form>
        )}

        <div className="space-y-2.5">
          {draft.methods.map((m) => (
            <div
              key={m.id}
              className="p-3.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-sm text-white">{m.name}</span>
                  <span className="px-2 py-0.5 rounded bg-white/10 text-[10px] uppercase font-semibold text-slate-300">
                    {METHOD_TYPE_LABELS[m.type] || m.type}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                      m.enabled
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-slate-500/20 text-slate-400'
                    }`}
                  >
                    {m.enabled ? 'Activă' : 'Dezactivată'}
                  </span>
                </div>
                <p className="text-[var(--text-secondary)]">{m.description}</p>
                {m.paymentUrl && (
                  <p className="text-[11px] text-[#38BDF8] truncate">Link: {m.paymentUrl}</p>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleToggleMethod(m.id)}
                  className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px]"
                >
                  {m.enabled ? 'Dezactivează' : 'Activează'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingMethodId(m.id);
                    setNewMethod({
                      type: 'stripe',
                      name: m.name,
                      description: m.description,
                      paymentUrl: m.paymentUrl || '',
                      accountDetails: m.accountDetails || '',
                      priceLabel: m.priceLabel || '',
                      enabled: m.enabled,
                    });
                    setShowAddMethod(true);
                  }}
                  aria-label={`Editează ${m.name}`}
                  className="p-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteMethod(m.id)}
                  aria-label={`Șterge ${m.name}`}
                  className="p-2 rounded-lg bg-red-500/15 text-red-400 hover:bg-red-500/25"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 3. Subscription Plans CRUD */}
      <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Planuri de abonament ({draft.plans.length})</h2>
            <p className="text-[var(--text-secondary)]">
              Configurează pachetele afișate pe pagina Abonament și linkuri dedicate de plată cu cardul per pachet.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingPlanId(null);
              setNewPlan(EMPTY_PLAN);
              setShowAddPlan((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[var(--accent)] font-medium"
          >
            <Plus className="w-3.5 h-3.5" />
            Adaugă plan
          </button>
        </div>

        {showAddPlan && (
          <form
            onSubmit={handleSavePlan}
            className="p-4 rounded-xl bg-[var(--bg-card)] border border-[var(--accent)]/40 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[var(--text-secondary)] mb-1">Nume plan</label>
                <input
                  type="text"
                  required
                  value={newPlan.name}
                  onChange={(e) => setNewPlan({ ...newPlan, name: e.target.value })}
                  placeholder="Abonament 1 Lună"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
                />
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] mb-1">Preț afișat</label>
                <input
                  type="text"
                  required
                  value={newPlan.price}
                  onChange={(e) => setNewPlan({ ...newPlan, price: e.target.value })}
                  placeholder="5 EUR"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
                />
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] mb-1">Sumă cenți (Stripe API)</label>
                <input
                  type="number"
                  min={0}
                  value={newPlan.amountCents ?? 500}
                  onChange={(e) => setNewPlan({ ...newPlan, amountCents: Number(e.target.value) || 0 })}
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] mb-1">Durată (zile)</label>
                <input
                  type="number"
                  min={1}
                  value={newPlan.durationDays}
                  onChange={(e) => setNewPlan({ ...newPlan, durationDays: Number(e.target.value) || 30 })}
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] tabular-nums"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[var(--text-secondary)] mb-1">Link Stripe (opțional)</label>
                <input
                  type="url"
                  value={newPlan.stripeLink || ''}
                  onChange={(e) => setNewPlan({ ...newPlan, stripeLink: e.target.value })}
                  placeholder="https://buy.stripe.com/..."
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[var(--text-secondary)] mb-1">Link PayPal (opțional)</label>
                <input
                  type="url"
                  value={newPlan.paypalLink || ''}
                  onChange={(e) => setNewPlan({ ...newPlan, paypalLink: e.target.value })}
                  placeholder="https://paypal.me/..."
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-[var(--text-secondary)] mb-1">Descriere</label>
                <input
                  type="text"
                  value={newPlan.description || ''}
                  onChange={(e) => setNewPlan({ ...newPlan, description: e.target.value })}
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-4">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(newPlan.highlighted)}
                    onChange={(e) => setNewPlan({ ...newPlan, highlighted: e.target.checked })}
                  />
                  <span>Evidențiat (Popular)</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={newPlan.enabled}
                    onChange={(e) => setNewPlan({ ...newPlan, enabled: e.target.checked })}
                  />
                  <span>Activ</span>
                </label>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-xl bg-[var(--accent)] text-[#090C12] font-semibold"
              >
                {editingPlanId ? 'Actualizează planul' : 'Salvează planul'}
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {draft.plans.map((p) => (
            <div
              key={p.id}
              className="p-3.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] flex flex-col justify-between gap-3"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm text-white">{p.name}</span>
                  <span className="text-[#38BDF8] font-bold">{p.price}</span>
                </div>
                <p className="text-[11px] text-[var(--text-secondary)] mt-1">
                  {p.durationDays} zile · {p.enabled ? 'Activ' : 'Ascuns'}
                </p>
                {p.description && (
                  <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">{p.description}</p>
                )}
              </div>
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setEditingPlanId(p.id);
                    setNewPlan({
                      name: p.name,
                      price: p.price,
                      amountCents: p.amountCents ?? 0,
                      durationDays: p.durationDays,
                      description: p.description || '',
                      stripeLink: p.stripeLink || '',
                      paypalLink: p.paypalLink || '',
                      highlighted: Boolean(p.highlighted),
                      enabled: p.enabled,
                    });
                    setShowAddPlan(true);
                  }}
                  aria-label={`Editează planul ${p.name}`}
                  className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDeletePlan(p.id)}
                  aria-label={`Șterge planul ${p.name}`}
                  className="p-1.5 rounded-lg bg-red-500/15 text-red-400 hover:bg-red-500/25"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 4. Live Payment Confirmation Requests */}
      <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">
              Cereri de plată și activare ({requests.length})
              {pendingCount > 0 && (
                <span className="ml-2 px-2 py-0.5 rounded-lg bg-amber-500/20 text-amber-300 text-xs">
                  {pendingCount} noi
                </span>
              )}
            </h2>
            <p className="text-[var(--text-secondary)]">
              Confirmările trimise de utilizatori apar live aici. Poți activa contul cu un singur click (+30 zile, +90 zile sau nelimitat).
            </p>
          </div>
        </div>

        {requests.length === 0 ? (
          <div className="p-5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-center text-[var(--text-secondary)]">
            Nu există cereri de plată trimise încă.
          </div>
        ) : (
          <div className="space-y-2.5">
            {requests.map((req) => (
              <div
                key={req.id}
                className="p-4 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] flex flex-col lg:flex-row lg:items-center justify-between gap-3"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-white">{req.email}</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                        req.status === 'approved'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : req.status === 'rejected'
                            ? 'bg-red-500/15 text-red-300'
                            : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {req.status === 'approved'
                        ? 'Activat'
                        : req.status === 'rejected'
                          ? 'Respins'
                          : 'În așteptare'}
                    </span>
                  </div>
                  <p className="text-slate-300">
                    {req.methodName} · {req.planName || 'Abonament'} ·{' '}
                    <span className="text-[#38BDF8] font-semibold">{req.amountLabel || '-'}</span>
                  </p>
                  {req.reference && (
                    <p className="text-[11px] text-slate-400">Referință: {req.reference}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={actionBusyId === req.id}
                    onClick={() => handleRequestAction(req, 'approve', 30)}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" /> +30 zile
                  </button>
                  <button
                    type="button"
                    disabled={actionBusyId === req.id}
                    onClick={() => handleRequestAction(req, 'approve', 90)}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 font-semibold disabled:opacity-50"
                  >
                    +90 zile
                  </button>
                  <button
                    type="button"
                    disabled={actionBusyId === req.id}
                    onClick={() => handleRequestAction(req, 'approve')}
                    className="px-2.5 py-1.5 rounded-lg bg-[#38BDF8]/15 hover:bg-[#38BDF8]/25 text-[#38BDF8] font-semibold disabled:opacity-50"
                  >
                    Nelimitat
                  </button>
                  {req.status === 'pending' && (
                    <button
                      type="button"
                      disabled={actionBusyId === req.id}
                      onClick={() => handleRequestAction(req, 'reject')}
                      className="px-2.5 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-300 font-medium disabled:opacity-50"
                    >
                      Respinge
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDeleteRequest(req.id)}
                    aria-label="Șterge cererea"
                    className="p-1.5 rounded-lg bg-white/5 hover:bg-red-500/20 text-slate-400 hover:text-red-300"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
