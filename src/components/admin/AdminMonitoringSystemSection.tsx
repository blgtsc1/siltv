import React, { useCallback, useEffect, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import {
  Activity,
  BarChart3,
  Check,
  Clock,
  Copy,
  Download,
  Globe,
  Monitor,
  Radio,
  RefreshCw,
  RotateCcw,
  Shield,
  Trash2,
  Tv,
  Upload,
  Users,
} from 'lucide-react';
import { db } from '@/lib/firebase';
import { useAuth } from '@/contexts/AuthContext';
import {
  DEFAULT_AUTH_PUBLIC,
  DEFAULT_BRANDING,
  DEFAULT_FEATURES,
  DEFAULT_LIMITS,
  DEFAULT_TEXTS,
} from '@/lib/defaults';
import type { AuditLogEntry, ClientErrorEntry } from '@/types/siltv';

interface VisitorSessionItem {
  visitorKey: string;
  ip: string;
  name: string;
  uid: string;
  path: string;
  device: string;
  browser: string;
  os: string;
  screen: string;
  referrer: string;
  firstSeenAt: number;
  sessionStartedAt: number;
  lastSeenAt: number;
  visitCount: number;
  sessionDurationSec: number;
  totalWatchSec: number;
  isOnlineNow: boolean;
  watching: {
    title: string;
    mediaType: string;
    group: string;
    startedAt: number;
    currentWatchSec: number;
  } | null;
  watchedChannels: Array<{
    title: string;
    mediaType: string;
    group: string;
    seconds: number;
    lastWatchedAt: number;
  }>;
}

interface AnalyticsPayload {
  summary: {
    totalVisits: number;
    visitsToday: number;
    uniqueVisitorsToday: number;
    visits24h: number;
    visits7d: number;
    uniqueVisitors7d: number;
    activeVisitorsNow: number;
    activeWatchingNow?: number;
    activeAuthVisitorsNow: number;
    activeAnonVisitorsNow: number;
    activeUsersNow: number;
    proxyRequestsTotal: number;
    proxyBlockedTotal: number;
    proxyErrorsTotal: number;
    recentErrorsCount: number;
  };
  userBreakdown: {
    total: number;
    approved: number;
    pending: number;
    rejected: number;
    blocked: number;
    verifiedEmail: number;
    unverifiedEmail: number;
    admins: number;
    new24h: number;
    new7d: number;
  };
  dailySeries: Array<{ date: string; label: string; visits: number; uniqueVisitors: number }>;
  hourlySeries: Array<{ hourKey: string; label: string; visits: number }>;
  topPages: Array<{ path: string; visits: number; uniqueVisitors: number }>;
  devices: Array<{ name: string; count: number; percent: number }>;
  browsers: Array<{ name: string; count: number; percent: number }>;
  oses: Array<{ name: string; count: number; percent: number }>;
  referrers: Array<{ name: string; count: number; percent: number }>;
  topUsers: Array<{
    uid: string;
    email: string;
    displayName: string;
    status: string;
    role: string;
    emailVerified: boolean;
    visits: number;
    lastSeenAt: number;
    lastPath: string;
    device: string;
    browser: string;
    isOnlineNow: boolean;
    createdAt: unknown;
  }>;
  visitorSessions?: VisitorSessionItem[];
  activeVisitors: Array<{
    visitorKey: string;
    ts: number;
    ip?: string;
    path: string;
    uid: string;
    email: string;
    device: string;
  }>;
  recentVisits: Array<{
    id: string;
    ts: number;
    path: string;
    visitorKey: string;
    ip?: string;
    uid: string;
    email: string;
    device: string;
    browser: string;
    os: string;
    referrer: string;
    screen: string;
    watchingTitle?: string;
    watchingType?: string;
  }>;
}

const PATH_LABELS: Record<string, string> = {
  '/': 'Acasă',
  '/live': 'Live TV',
  '/movies': 'Filme',
  '/series': 'Seriale',
  '/epg': 'Ghid TV (EPG)',
  '/sources': 'Surse / Liste',
  '/favorites': 'Favorite & Istoric',
  '/search': 'Căutare',
  '/settings': 'Setări',
  '/admin': 'Panou Admin',
  '/auth/login': 'Autentificare',
  '/auth/register': 'Înregistrare',
  '/auth/forgot-password': 'Resetare parolă',
  '/terms': 'Termeni de utilizare',
  '/privacy': 'Confidențialitate',
};

function formatRelativeTime(ts: number): string {
  if (!ts) return 'Niciodată';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `acum ${diffSec}s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `acum ${diffMin}m`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `acum ${diffH}h`;
  return new Date(ts).toLocaleDateString('ro-RO');
}

function formatDateTime(val: unknown): string {
  if (!val) return '-';
  const ms = typeof val === 'number' ? val : Date.parse(String(val));
  if (!Number.isFinite(ms) || ms <= 0) return '-';
  return new Date(ms).toLocaleString('ro-RO', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDurationSec(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds || 0));
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  const remSec = sec % 60;
  if (mins < 60) return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`;
  const hours = Math.floor(mins / 60);
  const remMin = mins % 60;
  return remMin > 0 ? `${hours}h ${remMin}m` : `${hours}h`;
}

function mediaTypeLabel(type?: string): string {
  if (type === 'movie') return 'Film';
  if (type === 'series') return 'Serial';
  return 'Live TV';
}

export const AdminMonitoringSection: React.FC = () => {
  const { getIdToken } = useAuth();
  const [subTab, setSubTab] = useState<'live' | 'traffic' | 'users' | 'logs'>('live');
  const [chartRange, setChartRange] = useState<'14d' | '24h'>('14d');
  const [breakdownTab, setBreakdownTab] = useState<'devices' | 'browsers' | 'oses' | 'referrers'>(
    'devices'
  );
  const [analytics, setAnalytics] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [liveNow, setLiveNow] = useState<number>(() => Date.now());
  const [confirmReset, setConfirmReset] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const [sessionSearch, setSessionSearch] = useState('');
  const [sessionFilter, setSessionFilter] = useState<'all' | 'online' | 'watching'>('all');
  const [copiedIpKey, setCopiedIpKey] = useState<string | null>(null);
  const [expandedHistory, setExpandedHistory] = useState<Record<string, boolean>>({});

  const [userSearch, setUserSearch] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState<string>('all');
  const [visitSearch, setVisitSearch] = useState('');

  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [clientErrors, setClientErrors] = useState<ClientErrorEntry[]>([]);
  const [logSearch, setLogSearch] = useState('');
  const [errSearch, setErrSearch] = useState('');

  const fetchAnalytics = useCallback(
    async (forceTokenRefresh = false) => {
      try {
        const doFetch = async (force: boolean) => {
          const token = await getIdToken(force);
          return fetch('/api/admin/analytics', {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
            cache: 'no-store',
          });
        };

        let res = await doFetch(forceTokenRefresh);
        if (res.status === 401 && !forceTokenRefresh) {
          res = await doFetch(true);
        }

        if (res.ok) {
          setAnalytics(await res.json());
          setFetchError(null);
        } else {
          const errJson = await res.json().catch(() => ({}));
          setFetchError(
            errJson?.error || `Nu s-au putut încărca statisticile (HTTP ${res.status}).`
          );
        }
      } catch {
        setFetchError('Nu s-a putut contacta serverul pentru statistici.');
      } finally {
        setLoading(false);
      }
    },
    [getIdToken]
  );

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = window.setInterval(() => {
      fetchAnalytics();
    }, 5_000);
    return () => window.clearInterval(id);
  }, [autoRefresh, fetchAnalytics]);

  useEffect(() => {
    const tick = window.setInterval(() => {
      setLiveNow(Date.now());
    }, 1000);
    return () => window.clearInterval(tick);
  }, []);

  useEffect(() => {
    const u1 = onSnapshot(collection(db, 'auditLogs'), (snap) => {
      const list: AuditLogEntry[] = [];
      snap.forEach((d) => list.push(d.data() as AuditLogEntry));
      setAuditLogs(list.reverse());
    });
    const u2 = onSnapshot(collection(db, 'clientErrors'), (snap) => {
      const list: ClientErrorEntry[] = [];
      snap.forEach((d) => list.push(d.data() as ClientErrorEntry));
      setClientErrors(list.reverse());
    });
    return () => {
      u1();
      u2();
    };
  }, []);

  const handleResetAnalytics = async () => {
    setActionMsg(null);
    const sendReset = async (force: boolean) => {
      const token = await getIdToken(force);
      return fetch('/api/admin/analytics/reset', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
    };
    let res = await sendReset(false);
    if (res.status === 401) {
      res = await sendReset(true);
    }
    const json = await res.json();
    setConfirmReset(false);
    setActionMsg(json.message || json.error);
    fetchAnalytics(false);
  };

  const copyIp = (key: string, ip: string) => {
    navigator.clipboard?.writeText(ip).catch(() => {});
    setCopiedIpKey(key);
    window.setTimeout(() => {
      setCopiedIpKey((curr) => (curr === key ? null : curr));
    }, 1800);
  };

  const exportSessionsCsv = () => {
    if (!analytics) return;
    const list = analytics.visitorSessions || [];
    const rows = [
      [
        'Status',
        'IP',
        'Utilizator/Nume',
        'Ce urmareste acum',
        'Tip media',
        'Timp vizionare acum (s)',
        'Timp total vizionare (s)',
        'Durata sesiune (s)',
        'Posturi urmarite',
        'Pagina curenta',
        'Dispozitiv',
        'OS',
        'Browser',
        'Rezolutie',
        'Sursa',
        'Prima conectare',
        'Ultima activitate',
      ].join(','),
      ...list.map((s) =>
        [
          s.isOnlineNow ? 'Online' : 'Offline',
          `"${s.ip}"`,
          `"${(s.name || 'Anonim').replace(/"/g, '""')}"`,
          `"${(s.watching?.title || '').replace(/"/g, '""')}"`,
          `"${s.watching ? mediaTypeLabel(s.watching.mediaType) : ''}"`,
          s.watching?.currentWatchSec ?? 0,
          s.totalWatchSec,
          s.sessionDurationSec,
          `"${s.watchedChannels
            .map((w) => `${w.title} (${formatDurationSec(w.seconds)})`)
            .join('; ')
            .replace(/"/g, '""')}"`,
          `"${s.path}"`,
          `"${s.device}"`,
          `"${s.os}"`,
          `"${s.browser}"`,
          `"${s.screen || ''}"`,
          `"${s.referrer}"`,
          `"${s.firstSeenAt ? new Date(s.firstSeenAt).toISOString() : ''}"`,
          `"${s.lastSeenAt ? new Date(s.lastSeenAt).toISOString() : ''}"`,
        ].join(',')
      ),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `siltv-conexiuni-ip-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  const exportVisitsCsv = () => {
    if (!analytics) return;
    const rows = [
      ['Data/Ora', 'IP', 'Pagina', 'Utilizator', 'Ce urmarea', 'Dispozitiv', 'Browser', 'OS', 'Sursa', 'Rezolutie'].join(','),
      ...analytics.recentVisits.map((v) =>
        [
          `"${new Date(v.ts).toISOString()}"`,
          `"${v.ip || ''}"`,
          `"${v.path}"`,
          `"${(v.email || 'Anonim').replace(/"/g, '""')}"`,
          `"${(v.watchingTitle || '').replace(/"/g, '""')}"`,
          `"${v.device}"`,
          `"${v.browser}"`,
          `"${v.os}"`,
          `"${v.referrer}"`,
          `"${v.screen || ''}"`,
        ].join(',')
      ),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `siltv-vizite-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  const exportUsersStatsCsv = () => {
    if (!analytics) return;
    const rows = [
      ['Email', 'Nume', 'Status', 'Rol', 'Email verificat', 'Vizite', 'Ultima pagina', 'Dispozitiv', 'Ultima activitate'].join(','),
      ...analytics.topUsers.map((u) =>
        [
          `"${u.email}"`,
          `"${(u.displayName || '').replace(/"/g, '""')}"`,
          u.status,
          u.role,
          u.emailVerified ? 'Da' : 'Nu',
          u.visits,
          `"${u.lastPath || ''}"`,
          `"${u.device || ''}"`,
          `"${u.lastSeenAt ? new Date(u.lastSeenAt).toISOString() : ''}"`,
        ].join(',')
      ),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `siltv-statistici-utilizatori-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  const filteredLogs = auditLogs.filter(
    (l) =>
      !logSearch ||
      l.action.toLowerCase().includes(logSearch.toLowerCase()) ||
      l.actorEmail.toLowerCase().includes(logSearch.toLowerCase()) ||
      l.target.toLowerCase().includes(logSearch.toLowerCase())
  );

  const filteredErrors = clientErrors.filter(
    (e) =>
      !errSearch ||
      e.message.toLowerCase().includes(errSearch.toLowerCase()) ||
      e.category.toLowerCase().includes(errSearch.toLowerCase())
  );

  const exportLogsCsv = () => {
    const rows = [
      ['ID', 'Admin', 'Actiune', 'Tinta', 'Valoare veche', 'Valoare noua'].join(','),
      ...filteredLogs.map((l) =>
        [
          l.id,
          l.actorEmail,
          l.action,
          l.target,
          `"${(l.oldValue || '').replace(/"/g, '""')}"`,
          `"${(l.newValue || '').replace(/"/g, '""')}"`,
        ].join(',')
      ),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `siltv-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  const sum = analytics?.summary;
  const ub = analytics?.userBreakdown;

  const filteredTopUsers = (analytics?.topUsers || []).filter((u) => {
    if (userStatusFilter === 'online' && !u.isOnlineNow) return false;
    if (
      userStatusFilter !== 'all' &&
      userStatusFilter !== 'online' &&
      u.status !== userStatusFilter
    ) {
      return false;
    }
    const q = userSearch.trim().toLowerCase();
    if (
      q &&
      !u.email.toLowerCase().includes(q) &&
      !(u.displayName || '').toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  const allSessions = analytics?.visitorSessions || [];
  const onlineSessionsCount = allSessions.filter((s) => s.isOnlineNow).length;
  const watchingSessionsCount = allSessions.filter((s) => s.isOnlineNow && s.watching).length;

  const filteredSessions = allSessions.filter((s) => {
    if (sessionFilter === 'online' && !s.isOnlineNow) return false;
    if (sessionFilter === 'watching' && !(s.isOnlineNow && s.watching)) return false;
    const q = sessionSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      s.ip.toLowerCase().includes(q) ||
      (s.name || '').toLowerCase().includes(q) ||
      (s.watching?.title || '').toLowerCase().includes(q) ||
      s.watchedChannels.some((w) => w.title.toLowerCase().includes(q)) ||
      s.device.toLowerCase().includes(q) ||
      s.browser.toLowerCase().includes(q) ||
      s.os.toLowerCase().includes(q) ||
      s.path.toLowerCase().includes(q)
    );
  });

  const filteredVisits = (analytics?.recentVisits || []).filter((v) => {
    const q = visitSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      v.path.toLowerCase().includes(q) ||
      (v.ip || '').toLowerCase().includes(q) ||
      (v.email || '').toLowerCase().includes(q) ||
      (v.watchingTitle || '').toLowerCase().includes(q) ||
      v.device.toLowerCase().includes(q) ||
      v.browser.toLowerCase().includes(q)
    );
  });

  const breakdownList = analytics ? analytics[breakdownTab] : [];
  const maxDailyVisits = Math.max(1, ...(analytics?.dailySeries || []).map((d) => d.visits));
  const maxHourlyVisits = Math.max(1, ...(analytics?.hourlySeries || []).map((h) => h.visits));
  const maxPageVisits = Math.max(1, ...(analytics?.topPages || []).map((p) => p.visits));

  return (
    <div className="space-y-6 text-xs">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] overflow-x-auto no-scrollbar max-w-full">
          {[
            { id: 'live', label: `Conexiuni live & IP (${onlineSessionsCount})`, icon: Radio },
            { id: 'traffic', label: 'Vizite și trafic', icon: BarChart3 },
            { id: 'users', label: 'Statistici utilizatori', icon: Users },
            { id: 'logs', label: 'Jurnal Audit și Erori', icon: Activity },
          ].map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id as 'live' | 'traffic' | 'users' | 'logs')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] cursor-pointer">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
            />
            <span>Auto-actualizare (5s)</span>
          </label>
          <button
            type="button"
            onClick={() => fetchAnalytics(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-[var(--accent)]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Reîmprospătează
          </button>
        </div>
      </div>

      {fetchError && (
        <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/35 text-xs text-red-300 flex flex-wrap items-center justify-between gap-2">
          <span>{fetchError}</span>
          <button
            type="button"
            onClick={() => fetchAnalytics(true)}
            className="px-3 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-white font-medium"
          >
            Reîncearcă
          </button>
        </div>
      )}

      {actionMsg && (
        <div className="p-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--accent)] text-xs">
          {actionMsg}
        </div>
      )}

      {/* KPI Summary Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-3">
        {[
          {
            label: 'Conectați acum',
            val: onlineSessionsCount || (sum?.activeVisitorsNow ?? 0),
            sub: `Privesc live: ${sum?.activeWatchingNow ?? watchingSessionsCount}`,
            accent: true,
          },
          {
            label: 'Privesc acum',
            val: sum?.activeWatchingNow ?? watchingSessionsCount,
            sub: `${allSessions.length} sesiuni salvate`,
            accent: (sum?.activeWatchingNow ?? watchingSessionsCount) > 0,
          },
          {
            label: 'Vizite azi',
            val: sum?.visitsToday ?? 0,
            sub: `Unici azi: ${sum?.uniqueVisitorsToday ?? 0}`,
          },
          {
            label: 'Vizite (7 zile)',
            val: sum?.visits7d ?? 0,
            sub: `Unici 7z: ${sum?.uniqueVisitors7d ?? 0}`,
          },
          {
            label: 'Total vizite',
            val: sum?.totalVisits ?? 0,
            sub: `Ultimele 24h: ${sum?.visits24h ?? 0}`,
          },
          {
            label: 'Conturi totale',
            val: ub?.total ?? 0,
            sub: `Aprobați: ${ub?.approved ?? 0}`,
          },
          {
            label: 'Autentificați activi',
            val: sum?.activeUsersNow ?? 0,
            sub: 'ultimele 15 min',
          },
          {
            label: 'Cereri Proxy',
            val: sum?.proxyRequestsTotal ?? 0,
            sub: `Erori: ${sum?.proxyErrorsTotal ?? 0}`,
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="p-3.5 rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] flex flex-col justify-between"
          >
            <div className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1.5">
              {kpi.accent && <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />}
              <span className="truncate">{kpi.label}</span>
            </div>
            <div className="text-xl font-semibold mt-1 tabular-nums">{kpi.val}</div>
            <div className="text-[10px] text-[var(--text-secondary)] mt-0.5 truncate">{kpi.sub}</div>
          </div>
        ))}
      </div>

      {/* TAB 0: LIVE CONNECTIONS, IP ADDRESSES & WATCHING ACTIVITY */}
      {subTab === 'live' && (
        <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold flex items-center gap-2">
                <Radio className="w-4 h-4 text-emerald-400" />
                <span>Conexiuni live, adrese IP și posturi urmărite ({filteredSessions.length})</span>
              </h2>
              <p className="text-[var(--text-secondary)] mt-0.5">
                Vezi în timp real cine intră pe aplicație, adresa IP, ce post TV / film urmărește, de cât timp și toate detaliile dispozitivului.
              </p>
            </div>

            <button
              type="button"
              onClick={exportSessionsCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[var(--accent)] font-medium"
            >
              <Download className="w-3.5 h-3.5" />
              Export conexiuni CSV
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              {[
                { id: 'all', label: `Toți (${allSessions.length})` },
                { id: 'online', label: `Online acum (${onlineSessionsCount})` },
                { id: 'watching', label: `Privesc acum (${watchingSessionsCount})` },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSessionFilter(f.id as 'all' | 'online' | 'watching')}
                  className={`px-3 py-1.5 rounded-xl font-medium transition-colors ${
                    sessionFilter === f.id
                      ? 'bg-[var(--accent)] text-white'
                      : 'bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <input
              type="search"
              value={sessionSearch}
              onChange={(e) => setSessionSearch(e.target.value)}
              placeholder="Caută IP, nume, post TV, dispozitiv, browser..."
              className="h-9 w-full sm:w-80 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
            />
          </div>

          {filteredSessions.length === 0 ? (
            <div className="p-8 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-center text-[var(--text-secondary)] space-y-1">
              <p className="font-medium text-[var(--text-primary)]">
                Nicio conexiune potrivită filtrului selectat.
              </p>
              <p>
                De îndată ce cineva deschide linkul aplicației sau pornește un post, va apărea automat aici cu adresa IP și durata vizionării.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredSessions.map((s) => {
                const isExpanded = Boolean(expandedHistory[s.visitorKey]);
                const shownChannels = isExpanded
                  ? s.watchedChannels
                  : s.watchedChannels.slice(0, 4);
                return (
                  <div
                    key={s.visitorKey}
                    className={`p-4 rounded-2xl bg-[var(--bg-card)] border space-y-3 transition-colors ${
                      s.isOnlineNow
                        ? 'border-emerald-500/35'
                        : 'border-[var(--border-subtle)]'
                    }`}
                  >
                    {/* Row 1: Identity, IP Address, Online Status & Live Watching */}
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 ${
                            s.isOnlineNow
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'bg-white/5 text-[var(--text-secondary)]'
                          }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full ${
                              s.isOnlineNow ? 'bg-emerald-400 animate-pulse' : 'bg-white/30'
                            }`}
                          />
                          {s.isOnlineNow ? 'ONLINE' : formatRelativeTime(s.lastSeenAt)}
                        </span>

                        <span className="font-semibold text-sm text-[var(--text-primary)] truncate">
                          {s.name || `Anonim (${s.visitorKey.slice(0, 10)})`}
                        </span>

                        <button
                          type="button"
                          onClick={() => copyIp(s.visitorKey, s.ip)}
                          title="Copiază adresa IP"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-[var(--accent)] font-mono text-[11px] tabular-nums text-[var(--accent)]"
                        >
                          <span>IP: {s.ip}</span>
                          {copiedIpKey === s.visitorKey ? (
                            <Check className="w-3 h-3 text-emerald-400" />
                          ) : (
                            <Copy className="w-3 h-3 opacity-70" />
                          )}
                        </button>
                      </div>

                      {/* Watching Now Box */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {s.watching ? (
                          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--accent)]/15 border border-[var(--accent)]/35">
                            <Tv className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                            <span className="font-semibold text-[var(--text-primary)]">
                              {s.watching.title}
                            </span>
                            <span className="text-[11px] text-[var(--text-secondary)]">
                              ({mediaTypeLabel(s.watching.mediaType)}
                              {s.watching.group ? ` · ${s.watching.group}` : ''})
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-[var(--accent)] text-white font-mono text-[11px] tabular-nums font-semibold">
                              {formatDurationSec(
                                s.watching.startedAt
                                  ? Math.max(
                                      s.watching.currentWatchSec,
                                      Math.round((liveNow - s.watching.startedAt) / 1000)
                                    )
                                  : s.watching.currentWatchSec
                              )}
                            </span>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[var(--text-secondary)] px-2.5 py-1 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)]">
                            Pagină: <strong className="text-[var(--text-primary)]">{PATH_LABELS[s.path] || s.path}</strong>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Row 2: Full Session Metrics & Technical Details */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-6 gap-2.5 pt-2 border-t border-[var(--border-subtle)]/60 text-[11px]">
                      <div>
                        <div className="text-[var(--text-secondary)]">Timp total vizionare</div>
                        <div className="font-semibold tabular-nums text-[var(--text-primary)] mt-0.5">
                          {formatDurationSec(s.totalWatchSec)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[var(--text-secondary)]">Durată sesiune</div>
                        <div className="font-semibold tabular-nums text-[var(--text-primary)] mt-0.5">
                          {formatDurationSec(s.sessionDurationSec)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[var(--text-secondary)]">Dispozitiv & OS</div>
                        <div className="font-medium text-[var(--text-primary)] mt-0.5 truncate">
                          {s.device} · {s.os}
                        </div>
                      </div>
                      <div>
                        <div className="text-[var(--text-secondary)]">Browser & Ecran</div>
                        <div className="font-medium text-[var(--text-primary)] mt-0.5 truncate">
                          {s.browser}
                          {s.screen ? ` (${s.screen})` : ''}
                        </div>
                      </div>
                      <div>
                        <div className="text-[var(--text-secondary)]">Sursă / Accesări</div>
                        <div className="font-medium text-[var(--text-primary)] mt-0.5 truncate">
                          {s.referrer} · {s.visitCount} viz.
                        </div>
                      </div>
                      <div>
                        <div className="text-[var(--text-secondary)]">Prima / Ultima activitate</div>
                        <div className="font-medium tabular-nums text-[var(--text-primary)] mt-0.5 truncate">
                          {formatDateTime(s.firstSeenAt)} → {formatDateTime(s.lastSeenAt)}
                        </div>
                      </div>
                    </div>

                    {/* Row 3: Watched Channels History for this IP */}
                    {s.watchedChannels.length > 0 && (
                      <div className="pt-2 border-t border-[var(--border-subtle)]/60 space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
                          <span>Posturi / titluri urmărite ({s.watchedChannels.length}):</span>
                          {s.watchedChannels.length > 4 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedHistory((prev) => ({
                                  ...prev,
                                  [s.visitorKey]: !prev[s.visitorKey],
                                }))
                              }
                              className="text-[var(--accent)] hover:underline font-medium"
                            >
                              {isExpanded
                                ? 'Ascunde'
                                : `Vezi toate (${s.watchedChannels.length})`}
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {shownChannels.map((wc, idx) => (
                            <span
                              key={`${wc.title}-${wc.mediaType}-${idx}`}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[11px]"
                            >
                              <span className="font-medium text-[var(--text-primary)]">
                                {wc.title}
                              </span>
                              <span className="text-[var(--text-secondary)]">·</span>
                              <span className="font-mono tabular-nums text-[var(--accent)]">
                                {formatDurationSec(wc.seconds)}
                              </span>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 1: TRAFFIC & VISITS */}
      {subTab === 'traffic' && (
        <div className="space-y-6">
          {/* Visits Chart (14 days / 24 hours) */}
          <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">Evoluție vizite și vizitatori unici</h2>
                <p className="text-[var(--text-secondary)]">
                  {chartRange === '14d'
                    ? 'Vizualizare zilnică pentru ultimele 14 zile (bare albastre = total vizite, bare verzi = vizitatori unici).'
                    : 'Distribuție pe ore pentru ultimele 24 de ore.'}
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => setChartRange('14d')}
                  className={`px-3 py-1 rounded-lg font-medium ${
                    chartRange === '14d'
                      ? 'bg-[var(--accent)] text-white'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  14 zile
                </button>
                <button
                  type="button"
                  onClick={() => setChartRange('24h')}
                  className={`px-3 py-1 rounded-lg font-medium ${
                    chartRange === '24h'
                      ? 'bg-[var(--accent)] text-white'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  24 ore
                </button>
              </div>
            </div>

            {chartRange === '14d' ? (
              <div className="grid grid-cols-14 gap-1.5 items-end h-44 pt-4">
                {(analytics?.dailySeries || []).map((d) => {
                  const hPct = Math.round((d.visits / maxDailyVisits) * 100);
                  const uPct = Math.round((d.uniqueVisitors / maxDailyVisits) * 100);
                  return (
                    <div
                      key={d.date}
                      title={`${d.date}: ${d.visits} vizite (${d.uniqueVisitors} unici)`}
                      className="flex flex-col items-center gap-1 h-full justify-end group"
                    >
                      <span className="text-[10px] tabular-nums text-[var(--text-secondary)] opacity-0 group-hover:opacity-100 transition-opacity">
                        {d.visits}
                      </span>
                      <div className="w-full flex items-end justify-center gap-0.5 flex-1 max-h-32">
                        <div
                          className="w-1/2 rounded-t bg-[var(--accent)] transition-all"
                          style={{ height: `${Math.max(d.visits > 0 ? 6 : 2, hPct)}%` }}
                        />
                        <div
                          className="w-1/2 rounded-t bg-emerald-400/80 transition-all"
                          style={{ height: `${Math.max(d.uniqueVisitors > 0 ? 6 : 2, uPct)}%` }}
                        />
                      </div>
                      <span className="text-[10px] text-[var(--text-secondary)] tabular-nums">
                        {d.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-12 sm:grid-cols-24 gap-1 items-end h-44 pt-4">
                {(analytics?.hourlySeries || []).map((h, i) => {
                  const hPct = Math.round((h.visits / maxHourlyVisits) * 100);
                  return (
                    <div
                      key={h.hourKey}
                      title={`${h.label}: ${h.visits} vizite`}
                      className="flex flex-col items-center gap-1 h-full justify-end group"
                    >
                      <span className="text-[10px] tabular-nums text-[var(--text-secondary)] opacity-0 group-hover:opacity-100 transition-opacity">
                        {h.visits}
                      </span>
                      <div className="w-full flex items-end justify-center flex-1 max-h-32">
                        <div
                          className="w-full rounded-t bg-[var(--accent)] transition-all"
                          style={{ height: `${Math.max(h.visits > 0 ? 6 : 2, hPct)}%` }}
                        />
                      </div>
                      <span className="text-[9px] text-[var(--text-secondary)] tabular-nums">
                        {i % 3 === 0 ? h.label.slice(0, 2) : ''}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Top Pages + Devices/Browser/OS/Referrers */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-[var(--accent)]" />
                <h2 className="text-base font-semibold">Cele mai vizitate pagini</h2>
              </div>
              {(!analytics || analytics.topPages.length === 0) ? (
                <p className="text-[var(--text-secondary)]">Nu există vizite înregistrate încă.</p>
              ) : (
                <div className="space-y-2.5">
                  {analytics.topPages.map((p) => {
                    const pct = Math.round((p.visits / maxPageVisits) * 100);
                    return (
                      <div key={p.path} className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="truncate">
                            <span className="font-medium">{PATH_LABELS[p.path] || p.path}</span>{' '}
                            <span className="text-[var(--text-secondary)] font-mono text-[11px]">
                              {p.path}
                            </span>
                          </div>
                          <div className="shrink-0 tabular-nums text-[var(--text-secondary)]">
                            <strong className="text-[var(--text-primary)]">{p.visits}</strong> vizite ·{' '}
                            {p.uniqueVisitors} unici
                          </div>
                        </div>
                        <div className="h-1.5 rounded-full bg-[var(--bg-card)] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[var(--accent)]"
                            style={{ width: `${Math.max(4, pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Monitor className="w-4 h-4 text-[var(--accent)]" />
                  <h2 className="text-base font-semibold">Mediu accesare & surse</h2>
                </div>
                <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
                  {[
                    { id: 'devices', label: 'Dispozitive' },
                    { id: 'browsers', label: 'Browsere' },
                    { id: 'oses', label: 'OS' },
                    { id: 'referrers', label: 'Surse' },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() =>
                        setBreakdownTab(tab.id as 'devices' | 'browsers' | 'oses' | 'referrers')
                      }
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium ${
                        breakdownTab === tab.id
                          ? 'bg-[var(--accent)] text-white'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {breakdownList.length === 0 ? (
                <p className="text-[var(--text-secondary)]">Fără date colectate încă.</p>
              ) : (
                <div className="space-y-2.5">
                  {breakdownList.map((item) => (
                    <div key={item.name} className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-medium">{item.name}</span>
                        <span className="tabular-nums text-[var(--text-secondary)]">
                          <strong className="text-[var(--text-primary)]">{item.count}</strong> ({item.percent}%)
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[var(--bg-card)] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-emerald-400"
                          style={{ width: `${Math.max(4, item.percent)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Active Visitors & Recent Visits Log */}
          <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[var(--accent)]" />
                <h2 className="text-base font-semibold">
                  Vizite recente ({filteredVisits.length})
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  value={visitSearch}
                  onChange={(e) => setVisitSearch(e.target.value)}
                  placeholder="Filtrează după pagină, email, browser..."
                  className="h-8 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                />
                <button
                  type="button"
                  onClick={exportVisitsCsv}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </button>
                {!confirmReset ? (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Resetează statistici
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleResetAnalytics}
                      className="px-2.5 py-1.5 rounded-xl bg-red-600 text-white font-medium"
                    >
                      Confirmă resetarea
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="px-2.5 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                    >
                      Anulează
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                    <th className="py-2 pr-3 font-medium">Moment</th>
                    <th className="py-2 pr-3 font-medium">IP</th>
                    <th className="py-2 pr-3 font-medium">Pagină</th>
                    <th className="py-2 pr-3 font-medium">Utilizator</th>
                    <th className="py-2 pr-3 font-medium">Ce urmărea</th>
                    <th className="py-2 pr-3 font-medium">Dispozitiv / Browser / OS</th>
                    <th className="py-2 pr-3 font-medium">Sursă</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredVisits.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-[var(--text-secondary)]">
                        Nicio vizită potrivită filtrului.
                      </td>
                    </tr>
                  ) : (
                    filteredVisits.map((v) => (
                      <tr key={v.id} className="border-b border-[var(--border-subtle)]/50">
                        <td className="py-2 pr-3 whitespace-nowrap tabular-nums text-[var(--text-secondary)]">
                          {formatDateTime(v.ts)}
                        </td>
                        <td className="py-2 pr-3 whitespace-nowrap font-mono text-[11px] text-[var(--accent)] tabular-nums">
                          {v.ip || '-'}
                        </td>
                        <td className="py-2 pr-3 font-mono text-[11px] text-[var(--text-secondary)]">
                          {v.path}
                        </td>
                        <td className="py-2 pr-3">
                          {v.email ? (
                            <span className="font-medium">{v.email}</span>
                          ) : (
                            <span className="text-[var(--text-secondary)]">
                              Anonim ({v.visitorKey.slice(0, 10)})
                            </span>
                          )}
                        </td>
                        <td className="py-2 pr-3 whitespace-nowrap">
                          {v.watchingTitle ? (
                            <span className="font-medium text-[var(--text-primary)]">
                              {v.watchingTitle}
                            </span>
                          ) : (
                            <span className="text-[var(--text-secondary)]">-</span>
                          )}
                        </td>
                        <td className="py-2 pr-3 text-[var(--text-secondary)]">
                          {v.device} · {v.browser} · {v.os}
                          {v.screen ? ` (${v.screen})` : ''}
                        </td>
                        <td className="py-2 pr-3 text-[var(--text-secondary)]">{v.referrer}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: USER STATISTICS */}
      {subTab === 'users' && (
        <div className="space-y-6">
          {/* Status Distribution Cards */}
          <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
            <h2 className="text-base font-semibold">Distribuție conturi utilizatori</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {[
                { label: 'Total conturi', val: ub?.total ?? 0, color: 'text-[var(--text-primary)]' },
                { label: 'Aprobați', val: ub?.approved ?? 0, color: 'text-emerald-400' },
                { label: 'În așteptare', val: ub?.pending ?? 0, color: 'text-amber-400' },
                { label: 'Respinși / Blocați', val: (ub?.rejected ?? 0) + (ub?.blocked ?? 0), color: 'text-red-400' },
                { label: 'Email verificat', val: `${ub?.verifiedEmail ?? 0} / ${ub?.total ?? 0}`, color: 'text-[var(--accent)]' },
                { label: 'Noi ultimele 7 zile', val: `+${ub?.new7d ?? 0}`, color: 'text-emerald-400' },
              ].map((c) => (
                <div
                  key={c.label}
                  className="p-3.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                >
                  <div className="text-[11px] text-[var(--text-secondary)]">{c.label}</div>
                  <div className={`text-lg font-semibold mt-1 tabular-nums ${c.color}`}>{c.val}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Per-user activity table */}
          <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold">
                Activitate per utilizator ({filteredTopUsers.length})
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Caută utilizator..."
                  className="h-8 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                />
                <select
                  value={userStatusFilter}
                  onChange={(e) => setUserStatusFilter(e.target.value)}
                  className="h-8 px-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                >
                  <option value="all">Toate statusurile</option>
                  <option value="online">Online acum</option>
                  <option value="guest">Vizitatori (cu nume)</option>
                  <option value="approved">Aprobați</option>
                  <option value="pending">În așteptare</option>
                  <option value="rejected">Respinși</option>
                  <option value="blocked">Blocați</option>
                </select>
                <button
                  type="button"
                  onClick={exportUsersStatsCsv}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </button>
              </div>
            </div>

            <div className="overflow-x-auto max-h-96 overflow-y-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                    <th className="py-2 pr-3 font-medium">Utilizator</th>
                    <th className="py-2 pr-3 font-medium">Status / Rol</th>
                    <th className="py-2 pr-3 font-medium">Vizite</th>
                    <th className="py-2 pr-3 font-medium">Ultima pagină</th>
                    <th className="py-2 pr-3 font-medium">Dispozitiv</th>
                    <th className="py-2 pr-3 font-medium">Ultima activitate</th>
                    <th className="py-2 pr-3 font-medium">Înregistrat</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTopUsers.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-[var(--text-secondary)]">
                        Niciun utilizator găsit.
                      </td>
                    </tr>
                  ) : (
                    filteredTopUsers.map((u) => (
                      <tr key={u.uid} className="border-b border-[var(--border-subtle)]/50">
                        <td className="py-2.5 pr-3">
                          <div className="flex items-center gap-2">
                            <span
                              title={u.isOnlineNow ? 'Online acum' : 'Inactiv'}
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                u.isOnlineNow ? 'bg-emerald-400' : 'bg-white/20'
                              }`}
                            />
                            <div className="min-w-0">
                              <div className="font-medium truncate">{u.email || u.uid}</div>
                              {u.displayName && (
                                <div className="text-[11px] text-[var(--text-secondary)] truncate">
                                  {u.displayName}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${
                              u.status === 'guest'
                                ? 'bg-sky-500/15 text-sky-400'
                                : u.status === 'approved'
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : u.status === 'pending'
                                ? 'bg-amber-500/15 text-amber-400'
                                : 'bg-red-500/15 text-red-400'
                            }`}
                          >
                            {u.status === 'guest' ? 'Vizitator' : u.status}
                          </span>
                          {u.role === 'admin' && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[var(--accent)]/20 text-[var(--accent)] text-[10px] font-semibold">
                              ADMIN
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 font-semibold tabular-nums">{u.visits}</td>
                        <td className="py-2.5 pr-3 font-mono text-[11px] text-[var(--text-secondary)]">
                          {u.lastPath || '-'}
                        </td>
                        <td className="py-2.5 pr-3 text-[var(--text-secondary)]">
                          {u.device ? `${u.device} (${u.browser})` : '-'}
                        </td>
                        <td className="py-2.5 pr-3 whitespace-nowrap text-[var(--text-secondary)]">
                          {formatRelativeTime(u.lastSeenAt)}
                        </td>
                        <td className="py-2.5 pr-3 whitespace-nowrap text-[var(--text-secondary)]">
                          {formatDateTime(u.createdAt)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: AUDIT LOG & CLIENT ERRORS */}
      {subTab === 'logs' && (
        <div className="space-y-6">
          {/* Audit Log */}
          <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold">Jurnal de activitate (Audit Log)</h2>
              <div className="flex items-center gap-2">
                <input
                  type="search"
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="Filtrează jurnal..."
                  className="h-8 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                />
                <button
                  type="button"
                  onClick={exportLogsCsv}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </button>
              </div>
            </div>

            <div className="max-h-72 overflow-y-auto space-y-2">
              {filteredLogs.slice(0, 100).map((l) => (
                <div
                  key={l.id}
                  className="p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--accent)]">{l.action}</span>
                    <span className="text-[var(--text-secondary)]">
                      {l.actorEmail} · Țintă: {l.target}
                    </span>
                  </div>
                  {(l.oldValue || l.newValue) && (
                    <div className="text-[11px] text-[var(--text-secondary)] truncate">
                      {l.oldValue ? `Vechi: ${l.oldValue.slice(0, 80)} ` : ''}
                      {l.newValue ? `→ Nou: ${l.newValue.slice(0, 80)}` : ''}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Client Errors */}
          <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold">Jurnal erori clienți</h2>
              <input
                type="search"
                value={errSearch}
                onChange={(e) => setErrSearch(e.target.value)}
                placeholder="Caută erori..."
                className="h-8 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />
            </div>
            <div className="max-h-60 overflow-y-auto space-y-2">
              {filteredErrors.length === 0 ? (
                <p className="text-[var(--text-secondary)]">Nicio eroare înregistrată.</p>
              ) : (
                filteredErrors.slice(0, 100).map((er) => (
                  <div
                    key={er.id}
                    className="p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                  >
                    <div className="font-medium text-red-400">
                      [{er.category}] {er.message}
                    </div>
                    {er.context && (
                      <div className="text-[11px] text-[var(--text-secondary)]">{er.context}</div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const AdminSystemSection: React.FC<{
  allConfig: Record<string, unknown>;
  onRestoreAll: (parsed: Record<string, any>) => Promise<void>;
}> = ({ allConfig, onRestoreAll }) => {
  const { getIdToken } = useAuth();
  const [admins, setAdmins] = useState<Array<{ uid: string; email: string }>>([]);
  const [newAdminUid, setNewAdminUid] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [diffPreview, setDiffPreview] = useState<{
    parsed: Record<string, any>;
    changes: string[];
  } | null>(null);
  const [resetConfirm, setResetConfirm] = useState(0);
  const [sysMsg, setSysMsg] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'admins'), (snap) => {
      const list: Array<{ uid: string; email: string }> = [];
      snap.forEach((d) => list.push(d.data() as { uid: string; email: string }));
      setAdmins(list);
    });
    return () => unsub();
  }, []);

  const handleExportConfig = () => {
    const json = JSON.stringify({ exportedAt: new Date().toISOString(), config: allConfig }, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `siltv-config-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };

  const handleImportPreview = async (file: File) => {
    const text = await file.text();
    const data = JSON.parse(text);
    const cfg = data.config || data;
    const changes: string[] = [];
    for (const sec of ['branding', 'texts', 'authPublic', 'features', 'limits']) {
      if (cfg[sec] && JSON.stringify(cfg[sec]) !== JSON.stringify(allConfig[sec])) {
        changes.push(`Secțiunea "${sec}" conține modificări față de configurația activă.`);
      }
    }
    setDiffPreview({ parsed: cfg, changes });
  };

  const handleManageAdmin = async (action: 'add' | 'remove', uid: string, email = '') => {
    setSysMsg(null);
    const sendManage = async (force: boolean) => {
      const token = await getIdToken(force);
      return fetch('/api/admin/admins/manage', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ action, uid, email }),
      });
    };
    let res = await sendManage(false);
    if (res.status === 401) {
      res = await sendManage(true);
    }
    const json = await res.json();
    if (!res.ok) setSysMsg(json.error || 'Eroare.');
    else setSysMsg('Lista de administratori a fost actualizată.');
  };

  return (
    <div className="space-y-6 text-xs">
      {/* Backup & Restore with Diff Preview */}
      <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
        <h2 className="text-base font-semibold">Backup și restaurare configurație</h2>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={handleExportConfig}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] text-white font-medium"
          >
            <Download className="w-3.5 h-3.5" />
            Descarcă backup JSON
          </button>
          <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>Importă JSON (previzualizare diferențe)</span>
            <input
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && handleImportPreview(e.target.files[0])}
            />
          </label>
        </div>

        {diffPreview && (
          <div className="p-4 rounded-xl bg-[var(--bg-card)] border border-[var(--accent)] space-y-3">
            <div className="font-semibold">Previzualizare diferențe înainte de aplicare</div>
            {diffPreview.changes.length === 0 ? (
              <p className="text-[var(--text-secondary)]">Configurația din fișier este identică cu cea curentă.</p>
            ) : (
              <ul className="list-disc pl-5 space-y-1">
                {diffPreview.changes.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  await onRestoreAll(diffPreview.parsed);
                  setDiffPreview(null);
                  setSysMsg('Configurația a fost restaurată.');
                }}
                className="px-4 py-2 rounded-xl bg-[var(--accent)] text-white font-medium"
              >
                Aplică restaurarea
              </button>
              <button
                type="button"
                onClick={() => setDiffPreview(null)}
                className="px-4 py-2 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
              >
                Anulează
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Admins Management */}
      <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-[var(--accent)]" />
          <h2 className="text-base font-semibold">Administratori ({admins.length})</h2>
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={newAdminUid}
            onChange={(e) => setNewAdminUid(e.target.value)}
            placeholder="UID utilizator"
            className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
          />
          <input
            type="email"
            value={newAdminEmail}
            onChange={(e) => setNewAdminEmail(e.target.value)}
            placeholder="Email administrator"
            className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
          />
          <button
            type="button"
            onClick={() => handleManageAdmin('add', newAdminUid.trim(), newAdminEmail.trim())}
            className="px-4 py-2 rounded-xl bg-[var(--accent)] text-white font-medium"
          >
            Adaugă admin
          </button>
        </div>

        {sysMsg && <p className="text-[#34D399]">{sysMsg}</p>}

        <div className="space-y-2">
          {admins.map((a) => (
            <div
              key={a.uid}
              className="p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] flex items-center justify-between"
            >
              <div>
                <div className="font-medium">{a.email || a.uid}</div>
                <div className="text-[11px] text-[var(--text-secondary)] font-mono">{a.uid}</div>
              </div>
              <button
                type="button"
                disabled={admins.length <= 1}
                onClick={() => handleManageAdmin('remove', a.uid)}
                className="p-1.5 rounded-lg text-red-400 disabled:opacity-30"
                title={admins.length <= 1 ? 'Nu poți elimina ultimul admin' : 'Elimină admin'}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Reset to defaults */}
      <div className="bg-[var(--bg-panel)] border border-red-500/30 rounded-2xl p-5 space-y-3">
        <h2 className="text-base font-semibold text-red-400">Resetare globală la setările implicite</h2>
        {resetConfirm === 0 && (
          <button
            type="button"
            onClick={() => setResetConfirm(1)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-500/15 border border-red-500/30 text-red-400 font-medium"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Resetează toate setările
          </button>
        )}
        {resetConfirm === 1 && (
          <div className="space-y-2">
            <p className="text-[var(--text-secondary)]">
              Confirmare dublă: toate modificările de branding, texte, reguli și limite vor reveni la valorile inițiale.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  await onRestoreAll({
                    branding: DEFAULT_BRANDING,
                    texts: DEFAULT_TEXTS,
                    authPublic: DEFAULT_AUTH_PUBLIC,
                    features: DEFAULT_FEATURES,
                    limits: DEFAULT_LIMITS,
                  });
                  setResetConfirm(0);
                  setSysMsg('Setările au fost resetate la valorile implicite.');
                }}
                className="px-4 py-2 rounded-xl bg-red-600 text-white font-medium"
              >
                Confirmă resetarea globală
              </button>
              <button
                type="button"
                onClick={() => setResetConfirm(0)}
                className="px-4 py-2 rounded-xl bg-[var(--bg-card)]"
              >
                Anulează
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
