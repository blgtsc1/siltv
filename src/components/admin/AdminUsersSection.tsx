import React, { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import {
  Ban,
  CalendarClock,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { db } from '@/lib/firebase';
import { useAuth } from '@/contexts/AuthContext';
import type { AccountRole, AuthPublicConfig, UserAccount } from '@/types/siltv';

export type ManualUserActionFn = (
  action: string,
  uids: string[],
  payload?: Record<string, unknown>
) => Promise<{ ok: boolean; message: string }>;

interface Props {
  users?: UserAccount[];
  statusFilter?: string;
  onChangeStatusFilter?: (next: string) => void;
  onManualUserAction?: ManualUserActionFn;
  authPublicDraft: AuthPublicConfig;
  onChangeAuthPublic: (next: AuthPublicConfig) => void;
  onSavePolicy: () => Promise<void>;
  savingPolicy: boolean;
}

const ACTIVATION_PRESETS: Array<{ label: string; days: number }> = [
  { label: 'Nelimitat (fără expirare)', days: 0 },
  { label: '+7 zile (test extins)', days: 7 },
  { label: '+30 zile (1 lună)', days: 30 },
  { label: '+90 zile (3 luni)', days: 90 },
  { label: '+365 zile (1 an)', days: 365 },
];

export const AdminUsersSection: React.FC<Props> = ({
  users: externalUsers,
  statusFilter: controlledStatusFilter,
  onChangeStatusFilter,
  onManualUserAction,
  authPublicDraft,
  onChangeAuthPublic,
  onSavePolicy,
  savingPolicy,
}) => {
  const { firebaseUser, getIdToken } = useAuth();
  const [internalUsers, setInternalUsers] = useState<UserAccount[]>([]);
  const [internalStatusFilter, setInternalStatusFilter] = useState<string>('all');

  const users = externalUsers ?? internalUsers;
  const statusFilter = controlledStatusFilter ?? internalStatusFilter;
  const setStatusFilter = (next: string) => {
    if (onChangeStatusFilter) onChangeStatusFilter(next);
    else setInternalStatusFilter(next);
  };

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [selectedUids, setSelectedUids] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const [activatingUser, setActivatingUser] = useState<UserAccount | null>(null);
  const [activateDays, setActivateDays] = useState<number>(30);
  const [activateNote, setActivateNote] = useState<string>('');

  const [suspendingUser, setSuspendingUser] = useState<UserAccount | null>(null);
  const [suspendReason, setSuspendReason] = useState<string>('');

  const [confirmDeleteUser, setConfirmDeleteUser] = useState<UserAccount | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const pageSize = 15;

  useEffect(() => {
    if (externalUsers !== undefined) return;
    const unsub = onSnapshot(
      collection(db, 'users'),
      (snap) => {
        const list: UserAccount[] = [];
        snap.forEach((d) => list.push(d.data() as UserAccount));
        setInternalUsers(list);
      },
      () => {}
    );
    return () => unsub();
  }, [externalUsers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users
      .filter((u) => {
        if (statusFilter !== 'all' && u.status !== statusFilter) return false;
        if (roleFilter !== 'all' && u.role !== roleFilter) return false;
        if (
          q &&
          !(u.email || '').toLowerCase().includes(q) &&
          !(u.displayName || '').toLowerCase().includes(q) &&
          !(u.note || '').toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => (a.email || '').localeCompare(b.email || ''));
  }, [users, search, statusFilter, roleFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  const runUserAction = async (
    action: string,
    uids: string[],
    payload?: Record<string, unknown>,
    key?: string
  ) => {
    setFeedback(null);
    setBusyKey(key || `${action}:${uids.join(',')}`);
    try {
      if (onManualUserAction) {
        const result = await onManualUserAction(action, uids, payload);
        setFeedback({ ok: result.ok, text: result.message });
        if (result.ok) setSelectedUids(new Set());
        return result;
      }

      const token = await getIdToken();
      const res = await fetch('/api/admin/users/action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ action, uids, payload }),
      });
      const json = await res.json();
      if (!res.ok) {
        const errText = json.error || 'Acțiunea a eșuat.';
        setFeedback({ ok: false, text: errText });
        return { ok: false, message: errText };
      }
      const okText = json.emailNote || `Acțiune executată pentru ${uids.length} cont(uri).`;
      setFeedback({ ok: true, text: okText });
      setSelectedUids(new Set());
      return { ok: true, message: okText };
    } catch (err) {
      const errText = err instanceof Error ? err.message : 'Eroare de conexiune.';
      setFeedback({ ok: false, text: errText });
      return { ok: false, message: errText };
    } finally {
      setBusyKey(null);
    }
  };

  const exportCsv = () => {
    const rows = [
      ['UID', 'Email', 'Nume', 'Status', 'Rol', 'Expirare', 'Verificat', 'Nota'].join(','),
      ...filtered.map((u) =>
        [
          u.uid,
          `"${(u.email || '').replace(/"/g, '""')}"`,
          `"${(u.displayName || '').replace(/"/g, '""')}"`,
          u.status,
          u.role,
          u.expiresAt || '',
          u.emailVerified ? 'Da' : 'Nu',
          `"${(u.note || '').replace(/"/g, '""')}"`,
        ].join(',')
      ),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `siltv-utilizatori-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  return (
    <div className="space-y-6">
      {/* Global Approval Policy */}
      <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold">Reguli globale de înregistrare și aprobare</h2>
          <button
            type="button"
            disabled={savingPolicy}
            onClick={onSavePolicy}
            className="px-4 py-2 rounded-xl bg-[var(--accent)] text-[#090C12] text-xs font-semibold disabled:opacity-50"
          >
            {savingPolicy ? 'Se salvează...' : 'Salvează regulile'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
            <span>Aprobare manuală activă</span>
            <input
              type="checkbox"
              checked={authPublicDraft.manualApprovalRequired}
              onChange={(e) =>
                onChangeAuthPublic({ ...authPublicDraft, manualApprovalRequired: e.target.checked })
              }
            />
          </label>
          <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
            <span>Aprobă automat după verificare email</span>
            <input
              type="checkbox"
              checked={authPublicDraft.autoApproveVerified}
              onChange={(e) =>
                onChangeAuthPublic({ ...authPublicDraft, autoApproveVerified: e.target.checked })
              }
            />
          </label>
          <div className="p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
              Număr maxim de conturi
            </label>
            <input
              type="number"
              value={authPublicDraft.maxAccounts}
              onChange={(e) =>
                onChangeAuthPublic({ ...authPublicDraft, maxAccounts: Number(e.target.value) || 0 })
              }
              className="w-full h-7 px-2 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] tabular-nums"
            />
          </div>
          <div className="p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
              Domenii permise (virgulă, gol=toate)
            </label>
            <input
              type="text"
              value={(authPublicDraft.allowedEmailDomains || []).join(', ')}
              onChange={(e) =>
                onChangeAuthPublic({
                  ...authPublicDraft,
                  allowedEmailDomains: e.target.value
                    .split(',')
                    .map((s) => s.trim().toLowerCase())
                    .filter(Boolean),
                })
              }
              className="w-full h-7 px-2 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
            />
          </div>
        </div>
      </div>

      {/* Filters, Search, Bulk Activation/Suspension Actions */}
      <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--text-secondary)] absolute left-3 top-2.5" />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Caută email, nume sau notă..."
                className="h-9 pl-8 pr-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filtrează după status"
              className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
            >
              <option value="all">Toate statusurile</option>
              <option value="pending">În așteptare (Test 20s)</option>
              <option value="approved">Active (Acces complet)</option>
              <option value="blocked">Suspendate</option>
              <option value="rejected">Respinse</option>
            </select>

            <select
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filtrează după rol"
              className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
            >
              <option value="all">Toate rolurile</option>
              <option value="user">Utilizator</option>
              <option value="moderator">Moderator</option>
              <option value="admin">Admin</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedUids.size > 0 && (
              <>
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() =>
                    runUserAction('activate', Array.from(selectedUids), { clearExpiry: true }, 'bulk-activate')
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#34D399]/15 text-[#34D399] text-xs font-semibold disabled:opacity-50"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  Activează ({selectedUids.size})
                </button>
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() =>
                    runUserAction('activate', Array.from(selectedUids), { durationDays: 30 }, 'bulk-30d')
                  }
                  className="px-3 py-1.5 rounded-lg bg-[#38BDF8]/15 text-[#38BDF8] text-xs font-semibold disabled:opacity-50"
                >
                  Activează +30 zile
                </button>
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() => runUserAction('suspend', Array.from(selectedUids), undefined, 'bulk-suspend')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-500/15 text-red-400 text-xs font-semibold disabled:opacity-50"
                >
                  <Ban className="w-3.5 h-3.5" />
                  Suspendă ({selectedUids.size})
                </button>
              </>
            )}
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
        </div>

        {feedback && (
          <div
            className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
              feedback.ok
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            {feedback.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <Ban className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                <th className="py-2.5 pr-3">
                  <input
                    type="checkbox"
                    aria-label="Selectează toți utilizatorii din pagină"
                    checked={paged.length > 0 && paged.every((u) => selectedUids.has(u.uid))}
                    onChange={(e) => {
                      const next = new Set(selectedUids);
                      paged.forEach((u) => (e.target.checked ? next.add(u.uid) : next.delete(u.uid)));
                      setSelectedUids(next);
                    }}
                  />
                </th>
                <th className="py-2.5 pr-4">Email & Nume</th>
                <th className="py-2.5 pr-4">Status acces</th>
                <th className="py-2.5 pr-4">Rol</th>
                <th className="py-2.5 pr-4">Email verificat</th>
                <th className="py-2.5 text-right">Activare / Suspendare manuală</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]/50">
              {paged.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[var(--text-secondary)]">
                    Nu există utilizatori pentru filtrul selectat.
                  </td>
                </tr>
              )}
              {paged.map((u) => {
                const isSelf = firebaseUser?.uid === u.uid;
                const isRowBusy = busyKey !== null && busyKey.includes(u.uid);
                const isExpired = Boolean(
                  u.status === 'approved' &&
                    u.expiresAt &&
                    Number.isFinite(Date.parse(String(u.expiresAt))) &&
                    Date.parse(String(u.expiresAt)) < Date.now()
                );

                return (
                  <tr key={u.uid} className="hover:bg-white/[0.02]">
                    <td className="py-3 pr-3">
                      <input
                        type="checkbox"
                        aria-label={`Selectează ${u.email}`}
                        checked={selectedUids.has(u.uid)}
                        onChange={(e) => {
                          const next = new Set(selectedUids);
                          if (e.target.checked) next.add(u.uid);
                          else next.delete(u.uid);
                          setSelectedUids(next);
                        }}
                      />
                    </td>
                    <td className="py-3 pr-4">
                      <div className="font-medium flex items-center gap-1.5">
                        <span>{u.email}</span>
                        {isSelf && (
                          <span className="px-1.5 py-0.5 rounded bg-[#38BDF8]/15 text-[#38BDF8] text-[10px] font-semibold">
                            Tu
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        {u.displayName || '-'} {u.note ? `· ${u.note}` : ''}
                      </div>
                    </td>
                    <td className="py-3 pr-4">
                      <div className="flex flex-col gap-0.5">
                        <span
                          className={`text-xs font-semibold ${
                            u.status === 'approved' && !isExpired
                              ? 'text-[#34D399]'
                              : u.status === 'pending' || isExpired
                                ? 'text-[#F5A524]'
                                : 'text-red-400'
                          }`}
                        >
                          {u.status === 'approved'
                            ? isExpired
                              ? 'Expirat (Test 20s)'
                              : 'Activ'
                            : u.status === 'pending'
                              ? 'În așteptare (Test 20s)'
                              : u.status === 'blocked'
                                ? 'Suspendat'
                                : 'Respins'}
                        </span>
                        {u.expiresAt && (
                          <span className="text-[10px] text-[var(--text-secondary)] tabular-nums">
                            Expiră: {new Date(u.expiresAt).toLocaleDateString('ro-RO')}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 pr-4">
                      <select
                        value={u.role}
                        disabled={isSelf}
                        aria-label={`Rol pentru ${u.email}`}
                        onChange={(e) =>
                          runUserAction('setRole', [u.uid], { role: e.target.value as AccountRole })
                        }
                        className="h-7 px-2 rounded bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs disabled:opacity-50"
                      >
                        <option value="user">user</option>
                        <option value="moderator">moderator</option>
                        <option value="admin">admin</option>
                      </select>
                    </td>
                    <td className="py-3 pr-4">{u.emailVerified ? 'Da' : 'Nu'}</td>
                    <td className="py-3 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {u.status !== 'approved' || isExpired ? (
                          <button
                            type="button"
                            disabled={isRowBusy}
                            onClick={() => {
                              setActivatingUser(u);
                              setActivateDays(30);
                              setActivateNote(u.note || '');
                            }}
                            title="Activează cont manual (alege durata)"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#34D399]/15 hover:bg-[#34D399]/25 text-[#34D399] font-semibold text-[11px] disabled:opacity-50"
                          >
                            {isRowBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <UserCheck className="w-3.5 h-3.5" />
                            )}
                            Activează
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isRowBusy}
                            onClick={() => {
                              setActivatingUser(u);
                              setActivateDays(30);
                              setActivateNote(u.note || '');
                            }}
                            title="Prelungește / modifică activarea"
                            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#38BDF8]/15 hover:bg-[#38BDF8]/25 text-[#38BDF8] font-medium text-[11px] disabled:opacity-50"
                          >
                            <CalendarClock className="w-3.5 h-3.5" />
                            +Durată
                          </button>
                        )}

                        {u.status !== 'blocked' ? (
                          <button
                            type="button"
                            disabled={isSelf || isRowBusy}
                            onClick={() => {
                              setSuspendingUser(u);
                              setSuspendReason('');
                            }}
                            title={
                              isSelf
                                ? 'Nu îți poți suspenda propriul cont'
                                : 'Suspendă contul manual și blochează accesul imediat'
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-400 font-semibold text-[11px] disabled:opacity-40"
                          >
                            <UserX className="w-3.5 h-3.5" />
                            Suspendă
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isRowBusy}
                            onClick={() => runUserAction('reactivate', [u.uid])}
                            title="Reactivează contul suspendat"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--accent)]/15 hover:bg-[var(--accent)]/25 text-[var(--accent)] font-semibold text-[11px] disabled:opacity-50"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Reactivează
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setEditingUser(u)}
                          className="px-2 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[11px]"
                        >
                          Editează
                        </button>

                        {!isSelf && (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteUser(u)}
                            title="Șterge cont"
                            aria-label={`Șterge contul ${u.email}`}
                            className="p-1.5 rounded-lg bg-red-500/15 text-red-400 hover:bg-red-500/25"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
          <span className="tabular-nums">Total: {filtered.length} utilizatori</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="px-2.5 py-1 rounded bg-[var(--bg-card)] disabled:opacity-40"
            >
              Anterior
            </button>
            <span className="tabular-nums">
              {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="px-2.5 py-1 rounded bg-[var(--bg-card)] disabled:opacity-40"
            >
              Următor
            </button>
          </div>
        </div>
      </div>

      {/* Manual Activation Modal (choose duration + optional note) */}
      {activatingUser && (
        <div
          className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Activare manuală cont"
        >
          <div className="w-full max-w-md bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-emerald-400">
                <UserCheck className="w-5 h-5" />
                <h3 className="text-base font-semibold text-white">Activează cont manual</h3>
              </div>
              <button
                type="button"
                onClick={() => setActivatingUser(null)}
                aria-label="Închide fereastra"
                className="p-1 text-[var(--text-secondary)] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs space-y-1">
              <p className="font-semibold text-white">{activatingUser.email}</p>
              <p className="text-[var(--text-secondary)]">
                Nume: {activatingUser.displayName || '-'} · Status curent: {activatingUser.status}
              </p>
            </div>

            <div className="space-y-2 text-xs">
              <p className="font-medium text-[var(--text-secondary)]">Alege durata de valabilitate</p>
              <div className="grid grid-cols-1 gap-1.5">
                {ACTIVATION_PRESETS.map((preset) => (
                  <button
                    key={preset.days}
                    type="button"
                    onClick={() => setActivateDays(preset.days)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition-colors flex items-center justify-between ${
                      activateDays === preset.days
                        ? 'bg-emerald-500/15 border-emerald-400 text-emerald-300 font-semibold'
                        : 'bg-[var(--bg-card)] border-[var(--border-subtle)] text-slate-200 hover:border-white/25'
                    }`}
                  >
                    <span>{preset.label}</span>
                    {activateDays === preset.days && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                  </button>
                ))}
              </div>
            </div>

            <div className="text-xs">
              <label className="block text-[var(--text-secondary)] mb-1">Notă internă (opțional)</label>
              <input
                type="text"
                maxLength={240}
                value={activateNote}
                onChange={(e) => setActivateNote(e.target.value)}
                placeholder="ex: Plată confirmată prin Stripe / PayPal"
                className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setActivatingUser(null)}
                className="px-4 py-2 rounded-xl border border-[var(--border-subtle)] text-xs"
              >
                Anulează
              </button>
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={async () => {
                  const target = activatingUser;
                  const payload =
                    activateDays > 0
                      ? { durationDays: activateDays, note: activateNote }
                      : { clearExpiry: true, note: activateNote };
                  setActivatingUser(null);
                  await runUserAction('activate', [target.uid], payload);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 text-[#090C12] text-xs font-bold disabled:opacity-50"
              >
                <UserCheck className="w-4 h-4" />
                Confirmă activarea
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manual Suspension Confirmation Modal */}
      {suspendingUser && (
        <div
          className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Suspendare manuală cont"
        >
          <div className="w-full max-w-md bg-[var(--bg-panel)] border border-red-500/30 rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-red-400">
                <Ban className="w-5 h-5" />
                <h3 className="text-base font-semibold">Suspendă contul manual</h3>
              </div>
              <button
                type="button"
                onClick={() => setSuspendingUser(null)}
                aria-label="Închide fereastra"
                className="p-1 text-[var(--text-secondary)] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Contul <strong className="text-white">{suspendingUser.email}</strong> va fi suspendat imediat, deconectat forțat și blocat de la redarea oricărui post TV sau film (inclusiv testul de 20s). Îl poți reactiva oricând ulterior.
            </p>

            <div className="text-xs">
              <label className="block text-[var(--text-secondary)] mb-1">
                Motiv suspendare (opțional — se salvează și se trimite pe email)
              </label>
              <textarea
                rows={2}
                maxLength={500}
                value={suspendReason}
                onChange={(e) => setSuspendReason(e.target.value)}
                placeholder="ex: Abonament neachitat / utilizare neautorizată..."
                className="w-full p-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setSuspendingUser(null)}
                className="px-4 py-2 rounded-xl border border-[var(--border-subtle)] text-xs"
              >
                Anulează
              </button>
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={async () => {
                  const target = suspendingUser;
                  const reason = suspendReason.trim();
                  setSuspendingUser(null);
                  await runUserAction('suspend', [target.uid], reason ? { note: reason } : undefined);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold disabled:opacity-50"
              >
                <Ban className="w-4 h-4" />
                Confirmă suspendarea
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit User Modal */}
      {editingUser && (
        <div className="fixed inset-0 z-[95] bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-semibold">Editează cont: {editingUser.email}</h3>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[var(--text-secondary)] mb-1">Nume afișat</label>
                <input
                  type="text"
                  value={editingUser.displayName || ''}
                  onChange={(e) => setEditingUser({ ...editingUser, displayName: e.target.value })}
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                />
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] mb-1">Notă internă</label>
                <textarea
                  rows={2}
                  value={editingUser.note || ''}
                  onChange={(e) => setEditingUser({ ...editingUser, note: e.target.value })}
                  className="w-full p-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--text-secondary)] mb-1">Expirare acces (opțional)</label>
                  <input
                    type="date"
                    value={editingUser.expiresAt ? editingUser.expiresAt.slice(0, 10) : ''}
                    onChange={(e) => setEditingUser({ ...editingUser, expiresAt: e.target.value })}
                    className="w-full h-9 px-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] mb-1">Limită liste</label>
                  <input
                    type="number"
                    value={editingUser.maxLists ?? 20}
                    onChange={(e) => setEditingUser({ ...editingUser, maxLists: Number(e.target.value) })}
                    className="w-full h-9 px-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => runUserAction('forceLogout', [editingUser.uid])}
                  className="px-3 py-1.5 rounded-xl bg-[#F5A524]/15 text-[#F5A524] font-medium"
                >
                  Forțează deconectarea
                </button>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="px-4 py-2 rounded-xl border border-[var(--border-subtle)] text-xs"
              >
                Anulează
              </button>
              <button
                type="button"
                onClick={async () => {
                  await runUserAction('updateMeta', [editingUser.uid], {
                    displayName: editingUser.displayName || '',
                    note: editingUser.note || '',
                    expiresAt: editingUser.expiresAt || '',
                    maxLists: editingUser.maxLists ?? 20,
                  });
                  setEditingUser(null);
                }}
                className="px-4 py-2 rounded-xl bg-[var(--accent)] text-[#090C12] text-xs font-semibold"
              >
                Salvează
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDeleteUser && (
        <div className="fixed inset-0 z-[95] bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-semibold text-red-400">Confirmare ștergere cont</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Ești sigur că vrei să ștergi definitiv contul <strong>{confirmDeleteUser.email}</strong>?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteUser(null)}
                className="px-4 py-2 rounded-xl border border-[var(--border-subtle)] text-xs"
              >
                Anulează
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = confirmDeleteUser;
                  setConfirmDeleteUser(null);
                  await runUserAction('delete', [target.uid]);
                }}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-medium"
              >
                Șterge definitiv
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
