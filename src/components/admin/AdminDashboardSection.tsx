import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Layers,
  RefreshCw,
  Sparkles,
  Trash2,
  Tv,
  Users,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useAppConfig } from '@/contexts/AppConfigContext';
import { analyzeDefaultChannels } from '@/lib/channelCatalog';
import type {
  DefaultChannelData,
  PaymentRequestItem,
  UserAccount,
} from '@/types/siltv';

interface DailySeriesPoint {
  date: string;
  label: string;
  visits: number;
  uniqueVisitors: number;
  authUsers?: number;
  activeUsers?: number;
  newRegistrations?: number;
}

interface DashboardAnalyticsPayload {
  summary?: {
    visitsToday?: number;
    uniqueVisitorsToday?: number;
    activeVisitorsNow?: number;
    activeUsersNow?: number;
    visits7d?: number;
    uniqueVisitors7d?: number;
  };
  dailySeries?: DailySeriesPoint[];
  dailySeries30d?: DailySeriesPoint[];
}

export interface AdminDashboardSectionProps {
  users: UserAccount[];
  paymentRequests: PaymentRequestItem[];
  defaultChannels: DefaultChannelData[];
  cleaningChannels: boolean;
  onCleanupAndOrganizeChannels: () => Promise<void>;
  onNavigateSection: (section: 'users' | 'content' | 'payments' | 'monitoring') => void;
}

const PLAN_PALETTE = [
  '#38BDF8', // Sky blue (Primary accent)
  '#10B981', // Emerald (Active / Paid)
  '#8B5CF6', // Violet (Annual / Premium)
  '#F59E0B', // Amber (Pending / Test 20s)
  '#06B6D4', // Cyan (Manual / Unlimited)
  '#EF4444', // Crimson (Suspended)
  '#64748B', // Slate (Other)
];

const GENRE_BAR_COLORS: Record<string, string> = {
  'Știri': '#38BDF8',
  Filme: '#8B5CF6',
  Sport: '#10B981',
  General: '#60A5FA',
  'Copii & Desene': '#F59E0B',
  Documentare: '#14B8A6',
  'Muzică': '#EC4899',
  Altele: '#64748B',
};

function parseTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') {
    const ms = Date.parse(val);
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof val === 'object' && val !== null) {
    const obj = val as { toMillis?: () => number; seconds?: number; _seconds?: number };
    if (typeof obj.toMillis === 'function') return obj.toMillis();
    if (typeof obj.seconds === 'number') return obj.seconds * 1000;
    if (typeof obj._seconds === 'number') return obj._seconds * 1000;
  }
  return 0;
}

function toDayKey(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '';
  return new Date(ms).toISOString().slice(0, 10);
}

interface CustomTooltipProps {
  active?: boolean;
  label?: string;
  payload?: Array<{
    name?: string;
    value?: number;
    color?: string;
    payload?: Record<string, unknown>;
  }>;
}

const DailyTooltip: React.FC<CustomTooltipProps> = ({ active, label, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const fullDate = String(payload[0]?.payload?.date || label || '');
  return (
    <div className="rounded-xl bg-[#0D111A] border border-white/15 px-3.5 py-2.5 shadow-2xl text-xs space-y-1.5">
      <div className="font-semibold text-slate-100 tabular-nums">{fullDate}</div>
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={`${entry.name}-${idx}`} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-2 text-slate-300">
              <span
                className="w-2 h-2 rounded-sm shrink-0"
                style={{ backgroundColor: entry.color || '#38BDF8' }}
              />
              {entry.name}
            </span>
            <span className="font-mono font-semibold text-white tabular-nums">
              {Number(entry.value || 0).toLocaleString('ro-RO')}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

const PlanTooltip: React.FC<CustomTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0];
  const data = item?.payload as
    | { name?: string; value?: number; percent?: number; priceLabel?: string }
    | undefined;
  if (!data) return null;
  return (
    <div className="rounded-xl bg-[#0D111A] border border-white/15 px-3.5 py-2.5 shadow-2xl text-xs space-y-1">
      <div className="font-semibold text-slate-100">{data.name}</div>
      <div className="text-slate-300 tabular-nums">
        <strong className="text-white">{data.value}</strong> utilizatori · {data.percent}%
      </div>
      {data.priceLabel && (
        <div className="text-[11px] text-[#38BDF8] tabular-nums">{data.priceLabel}</div>
      )}
    </div>
  );
};

export const AdminDashboardSection: React.FC<AdminDashboardSectionProps> = ({
  users,
  paymentRequests,
  defaultChannels,
  cleaningChannels,
  onCleanupAndOrganizeChannels,
  onNavigateSection,
}) => {
  const { getIdToken } = useAuth();
  const { paymentsConfig } = useAppConfig();

  const [analytics, setAnalytics] = useState<DashboardAnalyticsPayload | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(true);
  const [rangeDays, setRangeDays] = useState<7 | 14 | 30>(14);
  const [dailyMetricMode, setDailyMetricMode] = useState<'dau' | 'visits'>('dau');
  const [confirmCleanup, setConfirmCleanup] = useState(false);

  const loadAnalytics = useCallback(
    async (forceRefresh = false) => {
      setLoadingAnalytics(true);
      try {
        const doFetch = async (force: boolean) => {
          const token = await getIdToken(force);
          return fetch('/api/admin/analytics', {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
            cache: 'no-store',
          });
        };
        let res = await doFetch(forceRefresh);
        if (res.status === 401 && !forceRefresh) {
          res = await doFetch(true);
        }
        if (res.ok) {
          setAnalytics((await res.json()) as DashboardAnalyticsPayload);
        }
      } catch {
        // Fallback gracefully to Firestore-derived series
      } finally {
        setLoadingAnalytics(false);
      }
    },
    [getIdToken]
  );

  useEffect(() => {
    loadAnalytics(false);
  }, [loadAnalytics]);

  // Build daily active users series over 7 / 14 / 30 days combining server telemetry + Firestore user activity
  const dailyChartData = useMemo(() => {
    const serverByDate = new Map<string, DailySeriesPoint>();
    const rawSeries = analytics?.dailySeries30d || analytics?.dailySeries || [];
    for (const pt of rawSeries) {
      serverByDate.set(pt.date, pt);
    }

    const userActivityByDate = new Map<string, Set<string>>();
    const userCreatedByDate = new Map<string, number>();

    for (const u of users) {
      const createdMs = parseTimestampMs(u.createdAt);
      const updatedMs = parseTimestampMs(u.updatedAt);
      const createdDay = toDayKey(createdMs);
      const updatedDay = toDayKey(updatedMs);

      if (createdDay) {
        userCreatedByDate.set(createdDay, (userCreatedByDate.get(createdDay) || 0) + 1);
        if (!userActivityByDate.has(createdDay)) userActivityByDate.set(createdDay, new Set());
        userActivityByDate.get(createdDay)?.add(u.uid);
      }
      if (updatedDay) {
        if (!userActivityByDate.has(updatedDay)) userActivityByDate.set(updatedDay, new Set());
        userActivityByDate.get(updatedDay)?.add(u.uid);
      }
    }

    const now = Date.now();
    const result: Array<{
      date: string;
      label: string;
      activeUsers: number;
      authUsers: number;
      visits: number;
      newUsers: number;
    }> = [];

    for (let i = rangeDays - 1; i >= 0; i--) {
      const d = new Date(now - i * 86400_000);
      const dk = d.toISOString().slice(0, 10);
      const serverPt = serverByDate.get(dk);
      const firestoreActive = userActivityByDate.get(dk)?.size || 0;
      const serverActive = serverPt?.activeUsers ?? serverPt?.uniqueVisitors ?? 0;
      const serverAuth = serverPt?.authUsers ?? 0;
      const newUsers = Math.max(serverPt?.newRegistrations ?? 0, userCreatedByDate.get(dk) || 0);

      result.push({
        date: dk,
        label: `${dk.slice(8, 10)}.${dk.slice(5, 7)}`,
        activeUsers: Math.max(serverActive, firestoreActive),
        authUsers: Math.max(serverAuth, firestoreActive),
        visits: serverPt?.visits ?? firestoreActive,
        newUsers,
      });
    }

    return result;
  }, [analytics, users, rangeDays]);

  const dailySummaryStats = useMemo(() => {
    const todayPt = dailyChartData[dailyChartData.length - 1];
    const yesterdayPt = dailyChartData[dailyChartData.length - 2];
    const totalActiveWindow = dailyChartData.reduce((acc, p) => acc + p.activeUsers, 0);
    const avgDailyActive =
      dailyChartData.length > 0 ? Math.round((totalActiveWindow / dailyChartData.length) * 10) / 10 : 0;
    const peakActive = dailyChartData.reduce((max, p) => Math.max(max, p.activeUsers), 0);
    const todayDau = Math.max(
      todayPt?.activeUsers || 0,
      analytics?.summary?.uniqueVisitorsToday || 0,
      analytics?.summary?.activeVisitorsNow || 0
    );
    const deltaYesterday = todayDau - (yesterdayPt?.activeUsers || 0);
    return {
      todayDau,
      deltaYesterday,
      avgDailyActive,
      peakActive,
      onlineNow: analytics?.summary?.activeVisitorsNow || 0,
    };
  }, [dailyChartData, analytics]);

  // Build pricing plan distribution from real Firestore users + paymentRequests + paymentsConfig.plans
  const planDistribution = useMemo(() => {
    const configuredPlans = paymentsConfig.plans || [];
    const sortedPlans = [...configuredPlans].sort((a, b) => a.durationDays - b.durationDays);

    // Map each user to their latest approved payment request (if any)
    const latestApprovedReqByUid = new Map<string, PaymentRequestItem>();
    for (const req of paymentRequests) {
      if (req.status !== 'approved' || !req.uid) continue;
      const prev = latestApprovedReqByUid.get(req.uid);
      const reqMs = parseTimestampMs(req.updatedAt) || parseTimestampMs(req.createdAt);
      const prevMs = prev
        ? parseTimestampMs(prev.updatedAt) || parseTimestampMs(prev.createdAt)
        : 0;
      if (!prev || reqMs >= prevMs) {
        latestApprovedReqByUid.set(req.uid, req);
      }
    }

    const bucketCounts = new Map<
      string,
      { name: string; value: number; priceLabel: string; color: string; category: string }
    >();

    // Seed configured plans first so colors & order stay consistent
    configuredPlans.forEach((plan, idx) => {
      bucketCounts.set(plan.name, {
        name: plan.name,
        value: 0,
        priceLabel: `${plan.price} · ${plan.durationDays} zile`,
        color: PLAN_PALETTE[idx % 3],
        category: 'paid',
      });
    });

    const addBucket = (name: string, priceLabel: string, color: string, category: string) => {
      const existing = bucketCounts.get(name);
      if (existing) {
        existing.value += 1;
      } else {
        bucketCounts.set(name, { name, value: 1, priceLabel, color, category });
      }
    };

    const now = Date.now();
    let paidOrActiveCount = 0;

    for (const u of users) {
      const approvedReq = latestApprovedReqByUid.get(u.uid);

      if (u.status === 'blocked' || u.status === 'rejected') {
        addBucket('Suspendat / Blocat', 'Acces restricționat', '#EF4444', 'suspended');
        continue;
      }

      if (u.status === 'pending') {
        addBucket(
          'Test gratuit (20s)',
          'Fără abonament activ',
          '#F59E0B',
          'trial'
        );
        continue;
      }

      // Status is 'approved'
      const expMs = u.expiresAt ? Date.parse(String(u.expiresAt)) : 0;
      const isExpired = Number.isFinite(expMs) && expMs > 0 && expMs < now;
      if (isExpired) {
        addBucket('Expirat (Test 20s)', 'Necesită reînnoire', '#94A3B8', 'expired');
        continue;
      }

      paidOrActiveCount++;

      // 1. Exact plan match from approved payment request
      if (approvedReq?.planName) {
        const matchedPlan = configuredPlans.find(
          (p) => p.name.toLowerCase() === approvedReq.planName?.toLowerCase()
        );
        if (matchedPlan) {
          addBucket(
            matchedPlan.name,
            `${matchedPlan.price} · ${matchedPlan.durationDays} zile`,
            bucketCounts.get(matchedPlan.name)?.color || '#38BDF8',
            'paid'
          );
        } else {
          addBucket(
            approvedReq.planName,
            approvedReq.amountLabel || 'Plată aprobată',
            '#38BDF8',
            'paid'
          );
        }
        continue;
      }

      // 2. Infer tier from expiresAt duration if manually activated with a duration
      if (Number.isFinite(expMs) && expMs > now && sortedPlans.length > 0) {
        const createdOrUpdatedMs = parseTimestampMs(u.updatedAt) || parseTimestampMs(u.createdAt) || now;
        const totalDays = Math.max(
          1,
          Math.round((expMs - Math.min(createdOrUpdatedMs, now)) / 86400_000)
        );
        const closest = sortedPlans.reduce((best, plan) =>
          Math.abs(plan.durationDays - totalDays) < Math.abs(best.durationDays - totalDays)
            ? plan
            : best
        );
        addBucket(
          closest.name,
          `${closest.price} · ${closest.durationDays} zile`,
          bucketCounts.get(closest.name)?.color || '#38BDF8',
          'paid'
        );
        continue;
      }

      // 3. Admin or manually activated unlimited account
      if (u.role === 'admin') {
        addBucket('Administrator', 'Acces complet nelimitat', '#8B5CF6', 'admin');
      } else {
        addBucket('Activare manuală / Nelimitat', 'Fără dată de expirare', '#06B6D4', 'manual');
      }
    }

    const totalUsers = users.length;
    const entries = Array.from(bucketCounts.values())
      .filter((b) => b.value > 0)
      .sort((a, b) => b.value - a.value)
      .map((b) => ({
        ...b,
        percent: totalUsers > 0 ? Math.round((b.value / totalUsers) * 100) : 0,
      }));

    return {
      entries,
      totalUsers,
      paidOrActiveCount,
      pendingPaymentsCount: paymentRequests.filter((r) => r.status === 'pending').length,
      conversionPct: totalUsers > 0 ? Math.round((paidOrActiveCount / totalUsers) * 100) : 0,
    };
  }, [users, paymentRequests, paymentsConfig.plans]);

  // Live catalog duplicate & genre analysis
  const channelAnalysis = useMemo(
    () => analyzeDefaultChannels(defaultChannels),
    [defaultChannels]
  );

  const genreChartData = useMemo(
    () =>
      channelAnalysis.genreCounts
        .filter((g) => g.count > 0)
        .map((g) => ({
          genre: g.genre,
          count: g.count,
          color: GENRE_BAR_COLORS[g.genre] || '#38BDF8',
        })),
    [channelAnalysis.genreCounts]
  );

  const needsChannelAction =
    channelAnalysis.duplicates.length > 0 ||
    channelAnalysis.reclassifiedCount > 0 ||
    channelAnalysis.needsReorder;

  return (
    <div className="space-y-6 text-xs">
      {/* Row 1: Executive KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="p-4 rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between text-[var(--text-secondary)]">
            <span>Utilizatori activi azi</span>
            <Users className="w-4 h-4 text-[#38BDF8]" />
          </div>
          <div className="flex items-baseline gap-2.5">
            <span className="text-2xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
              {dailySummaryStats.todayDau.toLocaleString('ro-RO')}
            </span>
            <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
              {dailySummaryStats.deltaYesterday >= 0
                ? `+${dailySummaryStats.deltaYesterday}`
                : dailySummaryStats.deltaYesterday}{' '}
              față de ieri
            </span>
          </div>
          <div className="text-[11px] text-[var(--text-secondary)] tabular-nums">
            Online acum: {dailySummaryStats.onlineNow} · Medie ({rangeDays}z): {dailySummaryStats.avgDailyActive}/zi
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigateSection('users')}
          className="text-left p-4 rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-[#38BDF8]/60 transition-colors flex flex-col justify-between gap-2"
        >
          <div className="flex items-center justify-between text-[var(--text-secondary)]">
            <span>Conturi active / Total</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight text-emerald-400 tabular-nums">
              {planDistribution.paidOrActiveCount.toLocaleString('ro-RO')}
            </span>
            <span className="text-sm text-[var(--text-secondary)] tabular-nums">
              / {planDistribution.totalUsers.toLocaleString('ro-RO')}
            </span>
          </div>
          <div className="text-[11px] text-[var(--text-secondary)] tabular-nums">
            Rată activare: {planDistribution.conversionPct}% · Deschide gestionarea conturilor
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateSection('payments')}
          className="text-left p-4 rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-[#38BDF8]/60 transition-colors flex flex-col justify-between gap-2"
        >
          <div className="flex items-center justify-between text-[var(--text-secondary)]">
            <span>Planuri & Cereri plată</span>
            <CreditCard className="w-4 h-4 text-[#8B5CF6]" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
              {(paymentsConfig.plans || []).filter((p) => p.enabled).length}
            </span>
            <span className="text-[11px] text-[var(--text-secondary)]">planuri active</span>
          </div>
          <div className="text-[11px] text-[var(--text-secondary)] tabular-nums">
            {planDistribution.pendingPaymentsCount > 0 ? (
              <span className="text-amber-300 font-medium">
                {planDistribution.pendingPaymentsCount} cereri în așteptare de verificare
              </span>
            ) : (
              'Nicio cerere de plată în așteptare'
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateSection('content')}
          className="text-left p-4 rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-[#38BDF8]/60 transition-colors flex flex-col justify-between gap-2"
        >
          <div className="flex items-center justify-between text-[var(--text-secondary)]">
            <span>Catalog Live TV</span>
            <Tv className="w-4 h-4 text-[#38BDF8]" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
              {channelAnalysis.kept.length.toLocaleString('ro-RO')}
            </span>
            <span className="text-[11px] text-[var(--text-secondary)]">posturi unice</span>
          </div>
          <div className="text-[11px] tabular-nums">
            {channelAnalysis.duplicates.length > 0 ? (
              <span className="text-amber-300 font-medium">
                {channelAnalysis.duplicates.length} duplicate detectate · {channelAnalysis.reclassifiedCount} de încadrat
              </span>
            ) : channelAnalysis.reclassifiedCount > 0 ? (
              <span className="text-[#38BDF8]">
                0 duplicate · {channelAnalysis.reclassifiedCount} posturi de organizat pe genuri
              </span>
            ) : (
              <span className="text-emerald-400">
                0 duplicate · Organizat complet pe genuri
              </span>
            )}
          </div>
        </button>
      </div>

      {/* Row 2: Main Recharts Visualizations (Daily Active Users + Pricing Plan Distribution) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Left: Daily Active Users Recharts AreaChart */}
        <section className="xl:col-span-7 p-5 rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] flex flex-col gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-0.5">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Utilizatori activi zilnic
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Evoluția zilnică a utilizatorilor activi și a conturilor noi ({rangeDays} zile · vârf:{' '}
                <span className="font-mono text-[var(--text-primary)] tabular-nums">
                  {dailySummaryStats.peakActive}
                </span>
                /zi)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center p-1 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => setDailyMetricMode('dau')}
                  className={`px-2.5 py-1 rounded-lg font-medium whitespace-nowrap transition-colors ${
                    dailyMetricMode === 'dau'
                      ? 'bg-[#38BDF8] text-[#090C12]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Activi zilnic
                </button>
                <button
                  type="button"
                  onClick={() => setDailyMetricMode('visits')}
                  className={`px-2.5 py-1 rounded-lg font-medium whitespace-nowrap transition-colors ${
                    dailyMetricMode === 'visits'
                      ? 'bg-[#38BDF8] text-[#090C12]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Vizite
                </button>
              </div>

              <div className="flex items-center p-1 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
                {([7, 14, 30] as const).map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => setRangeDays(days)}
                    className={`px-2.5 py-1 rounded-lg font-medium tabular-nums whitespace-nowrap transition-colors ${
                      rangeDays === days
                        ? 'bg-white/10 text-white'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {days}z
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => loadAnalytics(true)}
                aria-label="Reîmprospătează datele graficului"
                className="p-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[#38BDF8] text-[var(--text-secondary)] hover:text-white transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingAnalytics ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          <div className="w-full h-[290px] min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dailyChartData} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="siltvDauFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#38BDF8" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#38BDF8" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="siltvSecondaryFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10B981" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#10B981" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.07)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#94A3B8', fontSize: 11 }}
                  axisLine={{ stroke: 'rgba(255,255,255,0.1)' }}
                  tickLine={false}
                  interval={rangeDays === 30 ? 3 : rangeDays === 14 ? 1 : 0}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#94A3B8', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip content={<DailyTooltip />} />
                {dailyMetricMode === 'dau' ? (
                  <>
                    <Area
                      type="monotone"
                      dataKey="activeUsers"
                      name="Utilizatori activi zilnic"
                      stroke="#38BDF8"
                      strokeWidth={2.2}
                      fill="url(#siltvDauFill)"
                      activeDot={{ r: 5, fill: '#38BDF8', stroke: '#090C12', strokeWidth: 2 }}
                    />
                    <Area
                      type="monotone"
                      dataKey="newUsers"
                      name="Conturi noi"
                      stroke="#10B981"
                      strokeWidth={2}
                      fill="url(#siltvSecondaryFill)"
                      activeDot={{ r: 4, fill: '#10B981', stroke: '#090C12', strokeWidth: 2 }}
                    />
                  </>
                ) : (
                  <>
                    <Area
                      type="monotone"
                      dataKey="visits"
                      name="Total vizite"
                      stroke="#38BDF8"
                      strokeWidth={2.2}
                      fill="url(#siltvDauFill)"
                      activeDot={{ r: 5, fill: '#38BDF8', stroke: '#090C12', strokeWidth: 2 }}
                    />
                    <Area
                      type="monotone"
                      dataKey="activeUsers"
                      name="Vizitatori unici"
                      stroke="#10B981"
                      strokeWidth={2}
                      fill="url(#siltvSecondaryFill)"
                      activeDot={{ r: 4, fill: '#10B981', stroke: '#090C12', strokeWidth: 2 }}
                    />
                  </>
                )}
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#38BDF8]" />
                {dailyMetricMode === 'dau' ? 'Utilizatori activi zilnic' : 'Total vizite'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#10B981]" />
                {dailyMetricMode === 'dau' ? 'Conturi noi create' : 'Vizitatori unici'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection('monitoring')}
              className="inline-flex items-center gap-1 text-[#38BDF8] hover:underline font-medium"
            >
              <span>Vezi sesiuni live & IP</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </section>

        {/* Right: Pricing Plan Distribution Recharts Donut PieChart */}
        <section className="xl:col-span-5 p-5 rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-0.5">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Distribuția pe planuri tarifare
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Împărțirea conturilor reale pe abonamente, activări manuale și test 20s
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection('payments')}
              className="text-[11px] text-[#38BDF8] hover:underline font-medium whitespace-nowrap shrink-0"
            >
              Editează planuri
            </button>
          </div>

          {planDistribution.entries.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-6 text-[var(--text-secondary)] space-y-2">
              <CreditCard className="w-8 h-8 opacity-40" />
              <p className="text-sm font-medium text-[var(--text-primary)]">
                Niciun utilizator înregistrat încă
              </p>
              <p>
                Pe măsură ce utilizatorii își creează conturi și aleg planuri tarifare, distribuția va apărea live aici.
              </p>
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-between gap-4">
              <div className="relative w-full h-[210px] min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={planDistribution.entries}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={62}
                      outerRadius={88}
                      paddingAngle={2}
                      stroke="#0D111A"
                      strokeWidth={2}
                    >
                      {planDistribution.entries.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip content={<PlanTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-2xl font-bold text-white tabular-nums">
                    {planDistribution.totalUsers}
                  </span>
                  <span className="text-[11px] text-[var(--text-secondary)]">conturi</span>
                </div>
              </div>

              <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                {planDistribution.entries.map((item) => (
                  <div
                    key={item.name}
                    className="py-2 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                      <div className="min-w-0">
                        <div className="font-medium text-[var(--text-primary)] truncate">
                          {item.name}
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] truncate">
                          {item.priceLabel}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <span className="font-semibold text-[var(--text-primary)]">{item.value}</span>
                      <span className="text-[var(--text-secondary)] ml-1.5">({item.percent}%)</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Row 3: Live TV Catalog Genres (Recharts BarChart) + One-Click Deduplicate & Organize */}
      <section className="p-5 rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#38BDF8]" />
              <span>Organizare posturi TV pe genuri & eliminare duplicate</span>
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Analiză live a colecției{' '}
              <span className="text-[var(--text-primary)] font-medium tabular-nums">
                {defaultChannels.length} posturi
              </span>{' '}
              ·{' '}
              <span className="text-[var(--text-primary)] font-medium tabular-nums">
                {channelAnalysis.kept.length} unice
              </span>{' '}
              ·{' '}
              <span
                className={`font-medium tabular-nums ${
                  channelAnalysis.duplicates.length > 0 ? 'text-amber-300' : 'text-emerald-400'
                }`}
              >
                {channelAnalysis.duplicates.length} duplicate
              </span>{' '}
              ·{' '}
              <span className="text-[var(--text-primary)] font-medium tabular-nums">
                {channelAnalysis.reclassifiedCount} de încadrat pe genuri
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {needsChannelAction ? (
              !confirmCleanup ? (
                <button
                  type="button"
                  disabled={cleaningChannels || defaultChannels.length === 0}
                  onClick={() => setConfirmCleanup(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#38BDF8] hover:bg-[#38BDF8]/90 text-[#090C12] font-semibold whitespace-nowrap disabled:opacity-50 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    Șterge duplicatele ({channelAnalysis.duplicates.length}) & Organizează pe genuri
                  </span>
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={cleaningChannels}
                    onClick={async () => {
                      await onCleanupAndOrganizeChannels();
                      setConfirmCleanup(false);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#090C12] font-semibold whitespace-nowrap disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>
                      {cleaningChannels ? 'Se aplică în Firestore...' : 'Confirmă curățarea & organizarea'}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={cleaningChannels}
                    onClick={() => setConfirmCleanup(false)}
                    className="px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-white"
                  >
                    Anulează
                  </button>
                </div>
              )
            ) : (
              <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                <CheckCircle2 className="w-4 h-4" />
                <span>Toate posturile sunt curate și organizate pe genuri</span>
              </span>
            )}

            <button
              type="button"
              onClick={() => onNavigateSection('content')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[#38BDF8] text-[var(--text-primary)] font-medium whitespace-nowrap"
            >
              <span>Deschide lista completă</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {genreChartData.length === 0 ? (
          <div className="p-6 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-center text-[var(--text-secondary)]">
            Nu există încă posturi în colecția de canale implicite. Importă o listă M3U din secțiunea{' '}
            <strong>6. Conținut implicit</strong>.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
            <div className="lg:col-span-8 h-[220px] min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={genreChartData}
                  margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="rgba(255,255,255,0.07)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="genre"
                    tick={{ fill: '#94A3B8', fontSize: 11 }}
                    axisLine={{ stroke: 'rgba(255,255,255,0.1)' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: '#94A3B8', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                    content={({ active, payload }) => {
                      if (!active || !payload || !payload.length) return null;
                      const pt = payload[0].payload as { genre: string; count: number };
                      return (
                        <div className="rounded-xl bg-[#0D111A] border border-white/15 px-3 py-2 shadow-xl text-xs">
                          <div className="font-semibold text-white">{pt.genre}</div>
                          <div className="text-slate-300 tabular-nums">
                            {pt.count} {pt.count === 1 ? 'post TV' : 'posturi TV'}
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="count" name="Posturi TV" radius={[6, 6, 0, 0]} maxBarSize={44}>
                    {genreChartData.map((entry) => (
                      <Cell key={entry.genre} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="lg:col-span-4 divide-y divide-[var(--border-subtle)] border-t lg:border-t-0 lg:border-l border-[var(--border-subtle)] lg:pl-5">
              {channelAnalysis.genreCounts.map((item) => (
                <div
                  key={item.genre}
                  className="py-1.5 flex items-center justify-between gap-2 text-xs"
                >
                  <span className="flex items-center gap-2 text-[var(--text-primary)]">
                    <span
                      className="w-2 h-2 rounded-sm shrink-0"
                      style={{ backgroundColor: GENRE_BAR_COLORS[item.genre] || '#38BDF8' }}
                    />
                    <span>{item.genre}</span>
                  </span>
                  <span className="font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                    {item.count}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
