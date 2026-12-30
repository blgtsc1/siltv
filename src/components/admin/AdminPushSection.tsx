import React, { useCallback, useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  Bell,
  BellRing,
  CheckCircle2,
  Clapperboard,
  Film,
  Link2,
  Megaphone,
  RefreshCw,
  Send,
  Smartphone,
  Sparkles,
  Trash2,
  Trophy,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '@/lib/firebase';
import { triggerAdminCacheRefresh } from '@/lib/publicBootstrap';
import { useAuth } from '@/contexts/AuthContext';
import type { PushNotificationCategory, PushNotificationItem } from '@/types/siltv';

const CATEGORY_OPTIONS: Array<{
  value: PushNotificationCategory;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { value: 'noutati', label: 'Noutăți', Icon: Sparkles },
  { value: 'filme', label: 'Filme', Icon: Film },
  { value: 'seriale', label: 'Seriale', Icon: Clapperboard },
  { value: 'sport', label: 'Sport / Digi Sport', Icon: Trophy },
  { value: 'sistem', label: 'Sistem', Icon: Megaphone },
];

const QUICK_ROUTES = [
  { label: 'Sport & Digi Sport', path: '/sport' },
  { label: 'Filme Online', path: '/movies' },
  { label: 'Desene', path: '/desene' },
  { label: 'TV Live', path: '/live' },
  { label: 'Addon TV', path: '/addons' },
  { label: 'Abonamente', path: '/plans' },
  { label: 'Acasă', path: '/' },
];

function getTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'string') return Date.parse(val) || 0;
  if (typeof val === 'object' && val !== null && 'toMillis' in val) {
    const fn = (val as { toMillis?: () => number }).toMillis;
    if (typeof fn === 'function') return fn.call(val);
  }
  if (typeof val === 'object' && val !== null && 'seconds' in val) {
    return Number((val as { seconds?: number })?.seconds || 0) * 1000;
  }
  return 0;
}

function formatSentDate(val: unknown): string {
  const ms = getTimestampMs(val);
  if (!ms) return 'Acum';
  return new Date(ms).toLocaleString('ro-RO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface PushStats {
  totalSubscriptions: number;
  vapidConfigured: boolean;
  publicKeyPreview: string;
}

interface AdminPushSectionProps {
  onNotify?: (msg: string) => void;
}

export const AdminPushSection: React.FC<AdminPushSectionProps> = ({ onNotify }) => {
  const { firebaseUser, getIdToken } = useAuth();

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState<PushNotificationCategory>('noutati');
  const [targetUrl, setTargetUrl] = useState('/movies');

  const [sending, setSending] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [stats, setStats] = useState<PushStats | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [history, setHistory] = useState<PushNotificationItem[]>([]);

  const fetchStats = useCallback(async () => {
    setLoadingStats(true);
    try {
      const token = await getIdToken();
      if (!token) return;
      const resp = await fetch('/api/admin/push/stats', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        const data = await resp.json();
        setStats({
          totalSubscriptions: Number(data.totalSubscriptions) || 0,
          vapidConfigured: Boolean(data.vapidConfigured),
          publicKeyPreview: String(data.publicKeyPreview || ''),
        });
      }
    } catch {
      // Non-fatal
    } finally {
      setLoadingStats(false);
    }
  }, [getIdToken]);

  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'pushNotifications'),
      (snap) => {
        const list: PushNotificationItem[] = [];
        snap.forEach((d) => {
          const data = d.data() as PushNotificationItem;
          if (data && data.id) list.push(data);
        });
        list.sort((a, b) => getTimestampMs(b.createdAt) - getTimestampMs(a.createdAt));
        setHistory(list);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'pushNotifications');
        } catch {
          // Handled cleanly
        }
      }
    );
    return () => unsub();
  }, []);

  const handleSendPush = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    const cleanTitle = title.trim().slice(0, 140);
    const cleanBody = body.trim().slice(0, 600);
    const cleanUrl = targetUrl.trim().startsWith('/')
      ? targetUrl.trim().slice(0, 500)
      : '/';

    if (!cleanTitle || !cleanBody) {
      setFeedback({ type: 'err', text: 'Completează titlul și mesajul notificării.' });
      return;
    }

    setSending(true);
    setFeedback(null);
    try {
      const notifId = `push_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

      // 1. Trigger Web Push delivery via backend VAPID server
      let webPushDelivered = 0;
      let webPushAttempted = 0;
      try {
        const token = await getIdToken();
        if (token) {
          const pushResp = await fetch('/api/admin/push/send', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              id: notifId,
              title: cleanTitle,
              body: cleanBody,
              category,
              url: cleanUrl,
            }),
          });
          if (pushResp.ok) {
            const pushData = await pushResp.json();
            webPushDelivered = Number(pushData.sent) || 0;
            webPushAttempted = Number(pushData.total) || 0;
          }
        }
      } catch {
        // Still publish to Firestore live channel even if Web Push had 0 subscribers
      }

      // 2. Save to Firestore pushNotifications so active sessions get instant toast & inbox entry
      await setDoc(doc(db, 'pushNotifications', notifId), {
        id: notifId,
        title: cleanTitle,
        body: cleanBody,
        category,
        url: cleanUrl,
        published: true,
        sentBy: firebaseUser.uid,
        sentByName: 'Echipa SilTV',
        deliveredCount: webPushDelivered,
        createdAt: serverTimestamp(),
      });
      triggerAdminCacheRefresh().catch(() => {});

      setTitle('');
      setBody('');
      fetchStats();

      const msg =
        webPushAttempted > 0
          ? `Notificarea a fost publicată live și trimisă prin Web Push către ${webPushDelivered}/${webPushAttempted} dispozitive.`
          : 'Notificarea a fost publicată live în aplicație pentru toți utilizatorii.';
      setFeedback({ type: 'ok', text: msg });
      onNotify?.(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Nu s-a putut trimite notificarea push.';
      setFeedback({ type: 'err', text: msg });
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await deleteDoc(doc(db, 'pushNotifications', id));
      triggerAdminCacheRefresh().catch(() => {});
      onNotify?.('Notificarea a fost ștearsă din istoric.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `pushNotifications/${id}`);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Notificări Push</h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Trimite alerte Web Push în timp real către dispozitivele abonate și în centrul de notificări al aplicației.
          </p>
        </div>
        <button
          type="button"
          onClick={fetchStats}
          disabled={loadingStats}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[var(--bg-card)] border border-white/10 hover:border-[#38BDF8]/50 text-xs font-medium text-[var(--text-primary)] whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingStats ? 'animate-spin' : ''}`} />
          Reîmprospătează status
        </button>
      </div>

      {/* KPI Summary Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-2xl bg-[var(--bg-panel)] border border-white/10 space-y-1">
          <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <Smartphone className="w-4 h-4 text-[#38BDF8]" />
            <span>Dispozitive Web Push abonate</span>
          </div>
          <div className="text-2xl font-bold tabular-nums text-[var(--text-primary)]">
            {stats ? stats.totalSubscriptions : '—'}
          </div>
          <p className="text-[11px] text-[var(--text-secondary)]">
            Abonamente active Service Worker
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-[var(--bg-panel)] border border-white/10 space-y-1">
          <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <BellRing className="w-4 h-4 text-emerald-400" />
            <span>Notificări trimise</span>
          </div>
          <div className="text-2xl font-bold tabular-nums text-[var(--text-primary)]">
            {history.length}
          </div>
          <p className="text-[11px] text-[var(--text-secondary)]">
            Livrate instant și salvate în Firestore
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-[var(--bg-panel)] border border-white/10 space-y-1">
          <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span>Server Web Push (VAPID)</span>
          </div>
          <div className="text-sm font-semibold text-emerald-400 pt-1">
            {stats?.vapidConfigured ? 'Configurat și activ' : 'Se verifică...'}
          </div>
          <p className="text-[11px] text-[var(--text-secondary)] truncate font-mono">
            {stats?.publicKeyPreview ? `Cheie: ${stats.publicKeyPreview}…` : 'Chei VAPID persistente'}
          </p>
        </div>
      </div>

      {/* Composer Form */}
      <form
        onSubmit={handleSendPush}
        className="p-5 rounded-2xl bg-[var(--bg-panel)] border border-white/10 space-y-4"
      >
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4 text-[#38BDF8]" />
          <h3 className="text-sm font-semibold">Compune o notificare push</h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Titlu notificare *
            </label>
            <input
              type="text"
              required
              maxLength={140}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex: Film nou adăugat HD / Meci Live pe Digi Sport 1"
              className="w-full h-10 px-3.5 rounded-xl bg-[var(--bg-card)] border border-white/10 text-sm focus:outline-none focus:border-[#38BDF8]"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Categorie
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as PushNotificationCategory)}
              className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-white/10 text-sm focus:outline-none focus:border-[#38BDF8]"
            >
              {CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value} className="bg-[#0D111A] text-[#F1F5F9]">
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Mesaj * ({body.length}/600)
          </label>
          <textarea
            rows={3}
            required
            maxLength={600}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Descrie pe scurt noutatea pe care o vor vedea utilizatorii pe ecran..."
            className="w-full p-3.5 rounded-xl bg-[var(--bg-card)] border border-white/10 text-sm focus:outline-none focus:border-[#38BDF8] resize-y"
          />
        </div>

        <div className="space-y-2">
          <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
            <Link2 className="w-3.5 h-3.5" />
            Pagină destinație la click (cale relativă)
          </label>
          <input
            type="text"
            maxLength={500}
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            placeholder="/sport, /movies, /desene, /addons..."
            className="w-full h-10 px-3.5 rounded-xl bg-[var(--bg-card)] border border-white/10 text-sm font-mono focus:outline-none focus:border-[#38BDF8]"
          />
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {QUICK_ROUTES.map((r) => (
              <button
                key={r.path}
                type="button"
                onClick={() => setTargetUrl(r.path)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors whitespace-nowrap ${
                  targetUrl === r.path
                    ? 'bg-[#38BDF8]/15 border-[#38BDF8] text-[#38BDF8]'
                    : 'bg-[var(--bg-card)] border-white/10 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        {feedback && (
          <div
            className={`p-3 rounded-xl text-xs border ${
              feedback.type === 'ok'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={sending}
            className="inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-[#38BDF8] hover:brightness-110 text-[#090C12] text-sm font-semibold transition whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
            {sending ? 'Se trimite...' : 'Trimite notificarea acum'}
          </button>
        </div>
      </form>

      {/* History List */}
      <div className="p-5 rounded-2xl bg-[var(--bg-panel)] border border-white/10 space-y-3">
        <h3 className="text-sm font-semibold">
          Istoric notificări trimise <span className="text-[var(--text-secondary)] tabular-nums">({history.length})</span>
        </h3>

        {history.length === 0 ? (
          <p className="text-xs text-[var(--text-secondary)] py-6 text-center">
            Nu a fost trimisă nicio notificare push încă.
          </p>
        ) : (
          <div className="divide-y divide-white/10">
            {history.map((item) => (
              <div
                key={item.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                    <span className="font-semibold text-[#38BDF8] uppercase tracking-wide">
                      {item.category}
                    </span>
                    <span>·</span>
                    <span className="tabular-nums">{formatSentDate(item.createdAt)}</span>
                    {typeof item.deliveredCount === 'number' && (
                      <>
                        <span>·</span>
                        <span className="tabular-nums">
                          {item.deliveredCount} dispozitive Web Push
                        </span>
                      </>
                    )}
                    {item.url && (
                      <>
                        <span>·</span>
                        <span className="font-mono text-[var(--text-primary)]/80">{item.url}</span>
                      </>
                    )}
                  </div>
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    {item.title}
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">{item.body}</p>
                </div>

                <button
                  type="button"
                  disabled={deletingId === item.id}
                  onClick={() => handleDelete(item.id)}
                  aria-label={`Șterge notificarea ${item.title}`}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--bg-card)] border border-white/10 hover:border-red-500/40 text-xs text-[var(--text-secondary)] hover:text-red-300 transition-colors whitespace-nowrap shrink-0 self-start sm:self-center"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Șterge
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
