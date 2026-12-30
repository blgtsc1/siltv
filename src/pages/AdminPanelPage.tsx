import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Activity,
  Ban,
  Bell,
  Clock,
  CreditCard,
  FileText,
  History,
  KeyRound,
  LayoutDashboard,
  Mail,
  Package,
  Palette,
  RotateCcw,
  Save,
  Search,
  Settings,
  Sliders,
  Tv,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { Header } from '@/components/Header';
import { useAppConfig } from '@/contexts/AppConfigContext';
import { fetchPublicBootstrap } from '@/lib/publicBootstrap';
import { useAuth } from '@/contexts/AuthContext';
import { db, handleFirestoreError, OperationType } from '@/lib/firebase';
import { analyzeDefaultChannels, CANONICAL_CHANNEL_GENRES } from '@/lib/channelCatalog';
import { AdminDashboardSection } from '@/components/admin/AdminDashboardSection';
import { AdminUsersSection } from '@/components/admin/AdminUsersSection';
import { AdminBrandingSection } from '@/components/admin/AdminBrandingSection';
import { AdminTextsPagesSection } from '@/components/admin/AdminTextsPagesSection';
import {
  AdminAuthSection,
  AdminFeaturesSection,
} from '@/components/admin/AdminAuthFeaturesSection';
import { AdminContentSection } from '@/components/admin/AdminContentSection';
import { AdminSmtpSection } from '@/components/admin/AdminSmtpSection';
import { AdminPaymentsSection } from '@/components/admin/AdminPaymentsSection';
import { AdminAddonsSection } from '@/components/admin/AdminAddonsSection';
import { AdminPushSection } from '@/components/admin/AdminPushSection';
import { AdminIpBlockSection } from '@/components/admin/AdminIpBlockSection';
import { Ban as IpBanIcon } from 'lucide-react';
import {
  AdminMonitoringSection,
  AdminSystemSection,
} from '@/components/admin/AdminMonitoringSystemSection';
import type {
  ConfigVersionEntry,
  DefaultChannelData,
  PaymentRequestItem,
  UserAccount,
} from '@/types/siltv';

type AdminSectionId =
  | 'dashboard'
  | 'users'
  | 'branding'
  | 'texts'
  | 'auth'
  | 'features'
  | 'content'
  | 'monitoring'
  | 'system'
  | 'smtp'
  | 'payments'
  | 'addons'
  | 'push'
  | 'ipblock';

const SECTIONS: Array<{ id: AdminSectionId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'users', label: '1. Utilizatori', icon: Users },
  { id: 'branding', label: '2. Aspect și branding', icon: Palette },
  { id: 'texts', label: '3. Texte și pagini', icon: FileText },
  { id: 'auth', label: '4. Autentificare și anti-roboți', icon: KeyRound },
  { id: 'features', label: '5. Funcții și reguli', icon: Sliders },
  { id: 'content', label: '6. Conținut implicit', icon: Tv },
  { id: 'monitoring', label: '7. Monitorizare și statistici', icon: Activity },
  { id: 'system', label: '8. Sistem', icon: Settings },
  { id: 'smtp', label: '9. Email și SMTP', icon: Mail },
  { id: 'payments', label: '10. Plăți și abonamente', icon: CreditCard },
  { id: 'addons', label: '11. Addon TV (.wgt / .apk)', icon: Package },
  { id: 'push', label: '12. Notificări Push', icon: Bell },
  { id: 'ipblock', label: '13. Blocare IP-uri', icon: IpBanIcon },
];

const GENRE_CATEGORY_IDS: Record<string, string> = {
  'Știri': 'cat_stiri',
  Filme: 'cat_filme',
  Sport: 'cat_sport',
  General: 'cat_general',
  'Copii & Desene': 'cat_copii',
  Documentare: 'cat_documentare',
  'Muzică': 'cat_muzica',
  Altele: 'cat_altele',
};

export const AdminPanelPage: React.FC = () => {
  const { branding, texts, authPublic, features, limits } = useAppConfig();
  const { firebaseUser, getIdToken, logout } = useAuth();

  const [activeSection, setActiveSection] = useState<AdminSectionId>('dashboard');
  const [adminSearch, setAdminSearch] = useState('');
  const [brandingDraft, setBrandingDraft] = useState(branding);
  const [textsDraft, setTextsDraft] = useState(texts);
  const [authPublicDraft, setAuthPublicDraft] = useState(authPublic);
  const [featuresDraft, setFeaturesDraft] = useState(features);
  const [limitsDraft, setLimitsDraft] = useState(limits);

  const [users, setUsers] = useState<UserAccount[]>([]);
  const [paymentRequests, setPaymentRequests] = useState<PaymentRequestItem[]>([]);
  const [defaultChannels, setDefaultChannels] = useState<DefaultChannelData[]>([]);
  const [cleaningChannels, setCleaningChannels] = useState(false);
  const [userStatusFilter, setUserStatusFilter] = useState<string>('all');

  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [versions, setVersions] = useState<ConfigVersionEntry[]>([]);
  const [pendingSection, setPendingSection] = useState<AdminSectionId | null>(null);

  // Live listeners for users, paymentRequests, and defaultChannels (powers Dashboard, Users & Catalog Cleanup)
  useEffect(() => {
    const unsubUsers = onSnapshot(
      collection(db, 'users'),
      (snap) => {
        const list: UserAccount[] = [];
        snap.forEach((d) => list.push(d.data() as UserAccount));
        setUsers(list);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'users');
        } catch {
          // Handled cleanly without crashing admin view
        }
      }
    );

    const unsubPayments = onSnapshot(
      collection(db, 'paymentRequests'),
      (snap) => {
        const list: PaymentRequestItem[] = [];
        snap.forEach((d) => list.push(d.data() as PaymentRequestItem));
        setPaymentRequests(list);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'paymentRequests');
        } catch {
          // Handled cleanly
        }
      }
    );

    const unsubChannels = onSnapshot(
      collection(db, 'defaultChannels'),
      (snap) => {
        const list: DefaultChannelData[] = [];
        snap.forEach((d) => list.push(d.data() as DefaultChannelData));
        list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        setDefaultChannels(list);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'defaultChannels');
        } catch {
          // Handled cleanly
        }
      }
    );

    return () => {
      unsubUsers();
      unsubPayments();
      unsubChannels();
    };
  }, []);

  // Permanently deduplicate & organize all Firestore defaultChannels by Romanian genre
  const handleCleanupAndOrganizeChannels = useCallback(async () => {
    if (cleaningChannels || defaultChannels.length === 0) return;
    setCleaningChannels(true);
    setToast(null);
    try {
      const analysis = analyzeDefaultChannels(defaultChannels);
      const duplicateIds = analysis.duplicates.map((d) => d.channel.id);

      // 1. Delete duplicate channel documents in chunks of 400
      for (let i = 0; i < duplicateIds.length; i += 400) {
        const batch = writeBatch(db);
        duplicateIds.slice(i, i + 400).forEach((id) => {
          batch.delete(doc(db, 'defaultChannels', id));
        });
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, 'defaultChannels');
          throw err;
        }
      }

      // 2. Update every kept channel with its canonical Romanian genre, order & sequential number
      const toUpdate = analysis.kept.filter(
        (ch) =>
          ch.group !== ch.targetGenre ||
          ch.order !== ch.targetOrder ||
          ch.number !== ch.targetNumber
      );

      for (let i = 0; i < toUpdate.length; i += 400) {
        const batch = writeBatch(db);
        toUpdate.slice(i, i + 400).forEach((ch) => {
          batch.update(doc(db, 'defaultChannels', ch.id), {
            group: ch.targetGenre,
            order: ch.targetOrder,
            number: ch.targetNumber,
            updatedAt: serverTimestamp(),
          });
        });
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, 'defaultChannels');
          throw err;
        }
      }

      // 3. Ensure canonical genre categories exist in defaultCategories
      const activeGenres = new Set(analysis.kept.map((c) => c.targetGenre));
      const catBatch = writeBatch(db);
      let catOps = 0;
      CANONICAL_CHANNEL_GENRES.forEach((genre, idx) => {
        if (!activeGenres.has(genre)) return;
        const catId = GENRE_CATEGORY_IDS[genre] || `cat_${idx}`;
        catBatch.set(doc(db, 'defaultCategories', catId), {
          id: catId,
          name: genre,
          order: idx,
          hidden: false,
          isAdult: false,
          updatedAt: serverTimestamp(),
        });
        catOps++;
      });
      if (catOps > 0) {
        try {
          await catBatch.commit();
        } catch {
          // Non-critical if categories sync encounters a constraint
        }
      }

      setToast(
        `Catalog curățat: ${duplicateIds.length} duplicate șterse definitiv și ${analysis.kept.length} posturi organizate pe genuri (Știri, Filme, Sport, General, Copii & Desene, Documentare, Muzică, Altele).`
      );
    } catch (err) {
      setToast(
        err instanceof Error
          ? err.message
          : 'Nu s-a putut finaliza curățarea și organizarea posturilor.'
      );
    } finally {
      setCleaningChannels(false);
    }
  }, [cleaningChannels, defaultChannels]);

  const userSummary = useMemo(() => {
    let active = 0;
    let pending = 0;
    let suspended = 0;
    for (const u of users) {
      if (u.status === 'approved') active++;
      else if (u.status === 'pending') pending++;
      else if (u.status === 'blocked' || u.status === 'rejected') suspended++;
    }
    return { total: users.length, active, pending, suspended };
  }, [users]);

  // Manual account activation, suspension, reactivation, role & metadata management with 401 retry + Firestore fallback
  const handleManualUserAction = useCallback(
    async (
      action: string,
      uids: string[],
      payload?: Record<string, unknown>
    ): Promise<{ ok: boolean; message: string }> => {
      if (!uids.length) {
        return { ok: false, message: 'Selectează cel puțin un utilizator.' };
      }

      if ((action === 'suspend' || action === 'block') && firebaseUser && uids.includes(firebaseUser.uid)) {
        const msg = 'Nu îți poți suspenda propriul cont de administrator.';
        setToast(msg);
        return { ok: false, message: msg };
      }

      const sendRequest = async (forceRefresh: boolean) => {
        const token = await getIdToken(forceRefresh);
        return fetch('/api/admin/users/action', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ action, uids, payload }),
        });
      };

      try {
        let res = await sendRequest(false);
        if (res.status === 401) {
          res = await sendRequest(true);
        }
        const json = await res.json().catch(() => ({}));
        if (res.ok && json.ok) {
          const msg =
            json.emailNote ||
            (action === 'activate' || action === 'approve'
              ? `Cont activat manual pentru ${uids.length} utilizator(i).`
              : action === 'suspend' || action === 'block'
                ? `Cont suspendat manual pentru ${uids.length} utilizator(i).`
                : action === 'reactivate' || action === 'unblock'
                  ? `Cont reactivat manual pentru ${uids.length} utilizator(i).`
                  : `Acțiune aplicată pentru ${uids.length} cont(uri).`);
          setToast(msg);
          return { ok: true, message: msg };
        }
        if (res.status >= 400 && res.status < 500 && res.status !== 404) {
          const errMsg = json.error || 'Acțiunea a fost respinsă de server.';
          setToast(errMsg);
          return { ok: false, message: errMsg };
        }
      } catch {
        // Fallback to direct Firestore SDK update below for activate/suspend/reactivate
      }

      // Direct Firestore SDK fallback for manual activation/suspension/reactivation
      if (['activate', 'approve', 'suspend', 'block', 'reactivate', 'unblock'].includes(action)) {
        try {
          for (const uid of uids) {
            const target = users.find((u) => u.uid === uid);
            const patch: Record<string, unknown> = {
              updatedAt: serverTimestamp(),
            };
            if (action === 'activate' || action === 'approve' || action === 'reactivate' || action === 'unblock') {
              patch.status = 'approved';
              const durationDays = Number(payload?.durationDays || 0);
              if (Number.isFinite(durationDays) && durationDays > 0 && durationDays <= 3650) {
                const existingMs = target?.expiresAt ? Date.parse(String(target.expiresAt)) : 0;
                const baseMs = Number.isFinite(existingMs) && existingMs > Date.now() ? existingMs : Date.now();
                patch.expiresAt = new Date(baseMs + durationDays * 24 * 60 * 60 * 1000).toISOString();
              } else if (payload?.clearExpiry === true) {
                patch.expiresAt = '';
              }
            } else {
              patch.status = 'blocked';
              patch.forceLogoutAt = Date.now();
            }
            if (typeof payload?.note === 'string' && payload.note.trim()) {
              patch.note = payload.note.trim().slice(0, 1000);
            }
            await updateDoc(doc(db, 'users', uid), patch);
          }
          const msg =
            action === 'suspend' || action === 'block'
              ? `Cont suspendat direct în Firestore pentru ${uids.length} utilizator(i).`
              : `Cont activat direct în Firestore pentru ${uids.length} utilizator(i).`;
          setToast(msg);
          return { ok: true, message: msg };
        } catch (err) {
          try {
            handleFirestoreError(err, OperationType.UPDATE, `users/${uids[0]}`);
          } catch {
            // Surface clean error text to admin
          }
          const errMsg =
            err instanceof Error ? err.message : 'Nu s-a putut actualiza statusul contului.';
          setToast(errMsg);
          return { ok: false, message: errMsg };
        }
      }

      const fallbackErr = 'Nu s-a putut executa acțiunea. Verifică conexiunea cu serverul.';
      setToast(fallbackErr);
      return { ok: false, message: fallbackErr };
    },
    [firebaseUser, getIdToken, users]
  );

  // Sync incoming live config when not dirty
  useEffect(() => {
    if (!dirty) {
      setBrandingDraft(branding);
      setTextsDraft(texts);
      setAuthPublicDraft(authPublic);
      setFeaturesDraft(features);
      setLimitsDraft(limits);
    }
  }, [branding, texts, authPublic, features, limits, dirty]);

  // Unsaved changes browser navigation warning
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  // 8-hour admin inactivity auto-expiration
  useEffect(() => {
    let lastActivity = Date.now();
    const bump = () => {
      lastActivity = Date.now();
    };
    window.addEventListener('mousemove', bump);
    window.addEventListener('keydown', bump);
    const id = window.setInterval(() => {
      if (Date.now() - lastActivity > 8 * 3600_000) {
        logout();
      }
    }, 60_000);
    return () => {
      window.removeEventListener('mousemove', bump);
      window.removeEventListener('keydown', bump);
      window.clearInterval(id);
    };
  }, [logout]);

  // Load version history for active config section
  const activeConfigKey =
    activeSection === 'branding'
      ? 'branding'
      : activeSection === 'texts'
      ? 'texts'
      : activeSection === 'auth' || activeSection === 'users' || activeSection === 'smtp'
      ? 'authPublic'
      : activeSection === 'features'
      ? 'features'
      : '';

  useEffect(() => {
    if (!historyOpen || !activeConfigKey) return;
    const q = query(collection(db, 'configVersions'), where('section', '==', activeConfigKey));
    const unsub = onSnapshot(q, (snap) => {
      const list: ConfigVersionEntry[] = [];
      snap.forEach((d) => list.push(d.data() as ConfigVersionEntry));
      setVersions(list.reverse());
    });
    return () => unsub();
  }, [historyOpen, activeConfigKey]);

  const saveConfigSection = async (section: string, data: unknown, summary: string) => {
    const sendSave = async (force: boolean) => {
      const token = await getIdToken(force);
      return fetch('/api/admin/config/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ section, data, summary }),
      });
    };
    let res = await sendSave(false);
    if (res.status === 401) {
      res = await sendSave(true);
    }
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Eroare la salvare.');
  };

  const handleSaveCurrentSection = async () => {
    setSaving(true);
    setToast(null);
    try {
      if (activeSection === 'branding') {
        await saveConfigSection('branding', brandingDraft, 'Actualizare branding');
      } else if (activeSection === 'texts') {
        await saveConfigSection('texts', textsDraft, 'Actualizare texte UI');
        await saveConfigSection('features', featuresDraft, 'Actualizare anunțuri și mesaje');
      } else if (activeSection === 'auth' || activeSection === 'users' || activeSection === 'smtp') {
        await saveConfigSection('authPublic', authPublicDraft, 'Actualizare politici și șabloane email');
      } else if (activeSection === 'features') {
        await saveConfigSection('features', featuresDraft, 'Actualizare funcții');
        await saveConfigSection('limits', limitsDraft, 'Actualizare limite și proxy');
      }
      setDirty(false);
      fetchPublicBootstrap(true).catch(() => {});
      setToast('Modificările au fost salvate și aplicate live.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Eroare la salvare.');
    } finally {
      setSaving(false);
    }
  };

  const handleDiscard = () => {
    setBrandingDraft(branding);
    setTextsDraft(texts);
    setAuthPublicDraft(authPublic);
    setFeaturesDraft(features);
    setLimitsDraft(limits);
    setDirty(false);
    setToast('Modificările nesalvate au fost anulate.');
  };

  const handleRollback = async (versionId: string) => {
    const sendRollback = async (force: boolean) => {
      const token = await getIdToken(force);
      return fetch('/api/admin/config/rollback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ versionId }),
      });
    };
    let res = await sendRollback(false);
    if (res.status === 401) {
      res = await sendRollback(true);
    }
    if (res.ok) {
      setDirty(false);
      setHistoryOpen(false);
      fetchPublicBootstrap(true).catch(() => {});
      setToast('S-a revenit la versiunea anterioară.');
    }
  };

  const switchSection = (next: AdminSectionId) => {
    if (dirty && next !== activeSection) {
      setPendingSection(next);
      return;
    }
    setDirty(false);
    setActiveSection(next);
  };

  const filteredSections = SECTIONS.filter(
    (s) => !adminSearch.trim() || s.label.toLowerCase().includes(adminSearch.trim().toLowerCase())
  );

  return (
    <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col">
      <Header />

      <div className="flex-1 flex flex-col lg:flex-row max-w-[1600px] w-full mx-auto">
        {/* Sidebar */}
        <aside className="lg:w-64 shrink-0 bg-[var(--bg-panel)] border-b lg:border-b-0 lg:border-r border-[var(--border-subtle)] p-4 space-y-4">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--text-secondary)] absolute left-3 top-2.5" />
            <input
              type="search"
              value={adminSearch}
              onChange={(e) => setAdminSearch(e.target.value)}
              placeholder="Caută în panou..."
              className="w-full h-9 pl-8 pr-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
            />
          </div>

          <nav className="flex lg:flex-col gap-1 overflow-x-auto no-scrollbar">
            {filteredSections.map((sec) => {
              const Icon = sec.icon;
              const active = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => switchSection(sec.id)}
                  className={`flex items-center gap-2.5 px-3 py-2.5 lg:py-2 rounded-xl text-xs font-medium whitespace-nowrap text-left transition-colors ${
                    active
                      ? 'bg-[var(--accent)] text-white'
                      : 'text-[var(--text-secondary)] hover:bg-white/5 hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="flex-1 truncate">{sec.label}</span>
                  {sec.id === 'users' && userSummary.pending > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${
                        active ? 'bg-black/25 text-white' : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {userSummary.pending}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main Admin Content */}
        <main className="flex-1 px-4 pt-5 pb-24 sm:p-6 lg:p-8 space-y-6 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
            <div>
              <h1 className="text-xl font-semibold">
                {SECTIONS.find((s) => s.id === activeSection)?.label}
              </h1>
              <p className="text-xs text-[var(--text-secondary)]">
                Modificările se propagă live către toți utilizatorii fără rebuild.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeConfigKey && (
                <button
                  type="button"
                  onClick={() => setHistoryOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs font-medium"
                >
                  <History className="w-3.5 h-3.5" />
                  Istoric versiuni
                </button>
              )}

              {['branding', 'texts', 'auth', 'features', 'smtp'].includes(activeSection) && (
                <>
                  {dirty && (
                    <button
                      type="button"
                      onClick={handleDiscard}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Anulează modificările
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSaveCurrentSection}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-medium disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {saving ? 'Se salvează...' : 'Salvează'}
                  </button>
                </>
              )}
            </div>
          </div>

          {toast && (
            <div className="p-3.5 rounded-xl bg-[var(--bg-panel)] border border-[var(--accent)] text-xs">
              {toast}
            </div>
          )}

          {activeSection === 'dashboard' && (
            <AdminDashboardSection
              users={users}
              paymentRequests={paymentRequests}
              defaultChannels={defaultChannels}
              cleaningChannels={cleaningChannels}
              onCleanupAndOrganizeChannels={handleCleanupAndOrganizeChannels}
              onNavigateSection={(sec) => switchSection(sec)}
            />
          )}

          {activeSection === 'users' && (
            <div className="space-y-5">
              {/* Quick Account Status Overview (Click any card to filter immediately) */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <button
                  type="button"
                  onClick={() => setUserStatusFilter('all')}
                  className={`text-left p-4 rounded-2xl border transition-all ${
                    userStatusFilter === 'all'
                      ? 'bg-[#38BDF8]/12 border-[#38BDF8]'
                      : 'bg-[var(--bg-panel)] border-[var(--border-subtle)] hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                    <span>Total conturi</span>
                    <Users className="w-4 h-4 text-[#38BDF8]" />
                  </div>
                  <p className="text-2xl font-bold mt-1.5 tabular-nums">{userSummary.total}</p>
                </button>

                <button
                  type="button"
                  onClick={() => setUserStatusFilter('approved')}
                  className={`text-left p-4 rounded-2xl border transition-all ${
                    userStatusFilter === 'approved'
                      ? 'bg-emerald-500/12 border-emerald-400'
                      : 'bg-[var(--bg-panel)] border-[var(--border-subtle)] hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                    <span>Conturi active</span>
                    <UserCheck className="w-4 h-4 text-emerald-400" />
                  </div>
                  <p className="text-2xl font-bold mt-1.5 text-emerald-400 tabular-nums">
                    {userSummary.active}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setUserStatusFilter('pending')}
                  className={`text-left p-4 rounded-2xl border transition-all ${
                    userStatusFilter === 'pending'
                      ? 'bg-amber-500/12 border-amber-400'
                      : 'bg-[var(--bg-panel)] border-[var(--border-subtle)] hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                    <span>În așteptare (Test 20s)</span>
                    <Clock className="w-4 h-4 text-amber-400" />
                  </div>
                  <p className="text-2xl font-bold mt-1.5 text-amber-400 tabular-nums">
                    {userSummary.pending}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setUserStatusFilter('blocked')}
                  className={`text-left p-4 rounded-2xl border transition-all ${
                    userStatusFilter === 'blocked'
                      ? 'bg-red-500/12 border-red-400'
                      : 'bg-[var(--bg-panel)] border-[var(--border-subtle)] hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                    <span>Conturi suspendate</span>
                    <Ban className="w-4 h-4 text-red-400" />
                  </div>
                  <p className="text-2xl font-bold mt-1.5 text-red-400 tabular-nums">
                    {userSummary.suspended}
                  </p>
                </button>
              </div>

              <AdminUsersSection
                users={users}
                statusFilter={userStatusFilter}
                onChangeStatusFilter={setUserStatusFilter}
                onManualUserAction={handleManualUserAction}
                authPublicDraft={authPublicDraft}
                onChangeAuthPublic={(n) => {
                  setAuthPublicDraft(n);
                  setDirty(true);
                }}
                onSavePolicy={handleSaveCurrentSection}
                savingPolicy={saving}
              />
            </div>
          )}

          {activeSection === 'branding' && (
            <AdminBrandingSection
              draft={brandingDraft}
              onChange={(n) => {
                setBrandingDraft(n);
                setDirty(true);
              }}
            />
          )}

          {activeSection === 'texts' && (
            <AdminTextsPagesSection
              textsDraft={textsDraft}
              onChangeTexts={(n) => {
                setTextsDraft(n);
                setDirty(true);
              }}
              featuresDraft={featuresDraft}
              onChangeFeatures={(n) => {
                setFeaturesDraft(n);
                setDirty(true);
              }}
            />
          )}

          {activeSection === 'auth' && (
            <AdminAuthSection
              draft={authPublicDraft}
              onChange={(n) => {
                setAuthPublicDraft(n);
                setDirty(true);
              }}
              onOpenSmtpTab={() => switchSection('smtp')}
            />
          )}

          {activeSection === 'smtp' && (
            <AdminSmtpSection
              draft={authPublicDraft}
              onChange={(n) => {
                setAuthPublicDraft(n);
                setDirty(true);
              }}
              onSaveTemplates={handleSaveCurrentSection}
              savingTemplates={saving}
            />
          )}

          {activeSection === 'payments' && <AdminPaymentsSection />}

          {activeSection === 'addons' && <AdminAddonsSection />}

          {activeSection === 'push' && <AdminPushSection onNotify={(msg) => setToast(msg)} />}

          {activeSection === 'ipblock' && <AdminIpBlockSection onNotify={(msg) => setToast(msg)} />}

          {activeSection === 'features' && (
            <AdminFeaturesSection
              featuresDraft={featuresDraft}
              onChangeFeatures={(n) => {
                setFeaturesDraft(n);
                setDirty(true);
              }}
              limitsDraft={limitsDraft}
              onChangeLimits={(n) => {
                setLimitsDraft(n);
                setDirty(true);
              }}
            />
          )}

          {activeSection === 'content' && <AdminContentSection />}

          {activeSection === 'monitoring' && <AdminMonitoringSection />}

          {activeSection === 'system' && (
            <AdminSystemSection
              allConfig={{
                branding: brandingDraft,
                texts: textsDraft,
                authPublic: authPublicDraft,
                features: featuresDraft,
                limits: limitsDraft,
              }}
              onRestoreAll={async (parsed) => {
                for (const key of ['branding', 'texts', 'authPublic', 'features', 'limits']) {
                  if (parsed[key]) {
                    await saveConfigSection(key, parsed[key], `Restaurare ${key}`);
                  }
                }
                setDirty(false);
              }}
            />
          )}
        </main>
      </div>

      {/* Version History Drawer */}
      {historyOpen && (
        <div className="fixed inset-0 z-[95] bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Istoric versiuni ({activeConfigKey})</h3>
              <button type="button" onClick={() => setHistoryOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto space-y-2 text-xs">
              {versions.length === 0 ? (
                <p className="text-[var(--text-secondary)]">Nu există versiuni salvate încă.</p>
              ) : (
                versions.map((v) => (
                  <div
                    key={v.id}
                    className="p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="font-medium">{v.summary}</div>
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        {v.changedByEmail || v.changedBy}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRollback(v.id)}
                      className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-white font-medium"
                    >
                      Revino la versiunea anterioară
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Unsaved Changes Confirmation Modal */}
      {pendingSection && (
        <div className="fixed inset-0 z-[95] bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-semibold">Modificări nesalvate</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Ai modificări nesalvate în secțiunea curentă. Vrei să continui fără a salva?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingSection(null)}
                className="px-4 py-2 rounded-xl border border-[var(--border-subtle)] text-xs"
              >
                Rămâi aici
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = pendingSection;
                  setPendingSection(null);
                  setDirty(false);
                  setActiveSection(target);
                }}
                className="px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-medium"
              >
                Renunță la modificări
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
