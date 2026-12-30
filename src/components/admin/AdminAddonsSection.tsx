import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BarChart3,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileCode2,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Star,
  Trash2,
  Tv,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { db, handleFirestoreError, OperationType } from '@/lib/firebase';
import { triggerAdminCacheRefresh } from '@/lib/publicBootstrap';
import type { TvAddonCategory, TvAddonItem, TvAddonType } from '@/types/siltv';

const ADDON_TYPES: Array<{ value: TvAddonType; label: string; hint: string }> = [
  { value: 'wgt', label: 'Samsung Smart TV (.wgt)', hint: 'Pachet Tizen .wgt' },
  { value: 'apk', label: 'Android / Android TV (.apk)', hint: 'Aplicație Android .apk / .xapk' },
  { value: 'addon', label: 'Addon / Plugin TV', hint: 'Extensie .zip, .json, .m3u sau link' },
  { value: 'other', label: 'Alt pachet TV', hint: 'WebOS .ipk sau alt format' },
];

const ADDON_CATEGORIES: TvAddonCategory[] = [
  'Smart TV',
  'Android TV',
  'Addon Player',
  'EPG / Utilitare',
  'Altele',
];

interface DailyAddonPoint {
  date: string;
  label: string;
  total: number;
  wgt: number;
  apk: number;
  addon: number;
}

interface TopAddonStat {
  addonId: string;
  name: string;
  type: TvAddonType;
  version: string;
  totalDownloads: number;
  lastDownloadedAt: number | null;
}

interface AdminAddonStatsResponse {
  totalDownloads: number;
  downloadsToday: number;
  downloads7d: number;
  downloads30d: number;
  byType: { wgt: number; apk: number; addon: number; other: number };
  dailySeries14d: DailyAddonPoint[];
  topAddons: TopAddonStat[];
  byAddon: Record<string, { downloads: number; lastDownloadedAt: number | null }>;
}

function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatShortDateTime(ms?: number | null): string {
  if (!ms || !Number.isFinite(ms)) return 'Niciodată';
  return new Date(ms).toLocaleString('ro-RO', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function isSafeDownloadUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/api/addons/file/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function inferTypeFromFilename(fileName: string): TvAddonType {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.wgt')) return 'wgt';
  if (lower.endsWith('.apk') || lower.endsWith('.xapk')) return 'apk';
  if (
    lower.endsWith('.zip') ||
    lower.endsWith('.json') ||
    lower.endsWith('.m3u') ||
    lower.endsWith('.m3u8')
  ) {
    return 'addon';
  }
  return 'other';
}

function inferCategoryFromType(type: TvAddonType): TvAddonCategory {
  if (type === 'wgt') return 'Smart TV';
  if (type === 'apk') return 'Android TV';
  if (type === 'addon') return 'Addon Player';
  return 'Altele';
}

function defaultPlatformForType(type: TvAddonType): string {
  if (type === 'wgt') return 'Samsung Smart TV (Tizen 2019+)';
  if (type === 'apk') return 'Android TV, Google TV, Fire TV & Telefon Android';
  if (type === 'addon') return 'SilTV Player / Kodi / Smart TV';
  return 'Smart TV / Multi-platformă';
}

interface AddonFormState {
  id: string | null;
  name: string;
  type: TvAddonType;
  category: TvAddonCategory;
  version: string;
  platform: string;
  description: string;
  installSteps: string;
  changelog: string;
  downloadUrl: string;
  fileName: string;
  originalFileName: string;
  fileSize: number;
  sha256: string;
  iconUrl: string;
  featured: boolean;
  enabled: boolean;
  order: number;
  createdAt?: unknown;
}

const EMPTY_FORM: AddonFormState = {
  id: null,
  name: '',
  type: 'wgt',
  category: 'Smart TV',
  version: 'v1.0.0',
  platform: 'Samsung Smart TV (Tizen 2019+)',
  description: '',
  installSteps: '',
  changelog: '',
  downloadUrl: '',
  fileName: '',
  originalFileName: '',
  fileSize: 0,
  sha256: '',
  iconUrl: '',
  featured: false,
  enabled: true,
  order: 0,
};

interface DownloadsTooltipProps {
  active?: boolean;
  label?: string;
  payload?: Array<{
    name?: string;
    value?: number;
    color?: string;
    payload?: DailyAddonPoint;
  }>;
}

const DownloadsTooltip: React.FC<DownloadsTooltipProps> = ({ active, label, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const fullDate = payload[0]?.payload?.date || label || '';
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
            <span className="font-semibold text-white tabular-nums">{entry.value ?? 0}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

export const AdminAddonsSection: React.FC = () => {
  const { getIdToken } = useAuth();
  const [addons, setAddons] = useState<TvAddonItem[]>([]);
  const [downloadStats, setDownloadStats] = useState<AdminAddonStatsResponse | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [resettingStats, setResettingStats] = useState(false);

  const [form, setForm] = useState<AddonFormState>(EMPTY_FORM);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [filterType, setFilterType] = useState<'all' | TvAddonType>('all');
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'tvAddons'),
      (snap) => {
        const list: TvAddonItem[] = [];
        snap.forEach((d) => list.push(d.data() as TvAddonItem));
        list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        setAddons(list);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'tvAddons');
        } catch {
          // Managed gracefully
        }
      }
    );
    return () => unsub();
  }, []);

  const fetchDownloadStats = useCallback(async () => {
    setLoadingStats(true);
    try {
      const requestOnce = async (forceRefresh: boolean) => {
        const token = await getIdToken(forceRefresh);
        return fetch('/api/admin/addons/stats', {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
      };
      let res = await requestOnce(false);
      if (res.status === 401) {
        res = await requestOnce(true);
      }
      if (res.ok) {
        const json = await res.json();
        if (json?.ok) {
          setDownloadStats(json as AdminAddonStatsResponse);
        }
      }
    } catch {
      // Non-blocking
    } finally {
      setLoadingStats(false);
    }
  }, [getIdToken]);

  useEffect(() => {
    fetchDownloadStats();
  }, [fetchDownloadStats]);

  const handleResetStats = async (addonId?: string) => {
    setResettingStats(true);
    setNotice(null);
    try {
      const sendReset = async (forceRefresh: boolean) => {
        const token = await getIdToken(forceRefresh);
        return fetch('/api/admin/addons/stats/reset', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(addonId ? { addonId } : {}),
        });
      };
      let res = await sendReset(false);
      if (res.status === 401) {
        res = await sendReset(true);
      }
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.ok) {
        setDownloadStats(json as AdminAddonStatsResponse);
        setNotice({
          kind: 'ok',
          text: addonId
            ? 'Statisticile de descărcare pentru pachetul selectat au fost resetate.'
            : 'Toate statisticile de descărcare Addon TV au fost resetate.',
        });
      }
    } catch {
      setNotice({ kind: 'err', text: 'Nu s-au putut reseta statisticile.' });
    } finally {
      setResettingStats(false);
    }
  };

  const getAddonDownloads = useCallback(
    (item: TvAddonItem) => {
      const s = downloadStats?.byAddon?.[item.id];
      const count = Math.max(Number(s?.downloads || 0), Number(item.downloadCount || 0));
      const lastAt = s?.lastDownloadedAt || item.lastDownloadedAt || null;
      return { count, lastAt };
    },
    [downloadStats]
  );

  const stats = useMemo(() => {
    let wgt = 0;
    let apk = 0;
    let addonCount = 0;
    let published = 0;
    for (const item of addons) {
      if (item.type === 'wgt') wgt++;
      else if (item.type === 'apk') apk++;
      else addonCount++;
      if (item.enabled) published++;
    }
    return { total: addons.length, wgt, apk, addonCount, published };
  }, [addons]);

  const topAddonsMerged = useMemo(() => {
    const map = new Map<string, TopAddonStat>();
    for (const a of addons) {
      const { count, lastAt } = getAddonDownloads(a);
      map.set(a.id, {
        addonId: a.id,
        name: a.name,
        type: a.type,
        version: a.version,
        totalDownloads: count,
        lastDownloadedAt: lastAt,
      });
    }
    for (const t of downloadStats?.topAddons || []) {
      if (!map.has(t.addonId)) {
        map.set(t.addonId, t);
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.totalDownloads - a.totalDownloads)
      .slice(0, 6);
  }, [addons, downloadStats, getAddonDownloads]);

  const filteredAddons = useMemo(() => {
    if (filterType === 'all') return addons;
    return addons.filter((a) => a.type === filterType);
  }, [addons, filterType]);

  const handleFileUpload = async (file: File) => {
    setNotice(null);
    if (file.size > 120 * 1024 * 1024) {
      setNotice({ kind: 'err', text: 'Fișierul depășește limita maximă de 120 MB.' });
      return;
    }

    setUploading(true);
    try {
      const uploadOnce = async (forceRefresh: boolean) => {
        const token = await getIdToken(forceRefresh);
        return fetch('/api/admin/addons/upload', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'x-file-name': encodeURIComponent(file.name),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: file,
        });
      };

      let res = await uploadOnce(false);
      if (res.status === 401) {
        res = await uploadOnce(true);
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Nu s-a putut încărca fișierul pe server.');
      }

      const inferredType = inferTypeFromFilename(file.name);
      const baseTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();

      setForm((prev) => ({
        ...prev,
        name: prev.name.trim() ? prev.name : baseTitle,
        type: inferredType,
        category: inferCategoryFromType(inferredType),
        platform: prev.platform.trim() ? prev.platform : defaultPlatformForType(inferredType),
        downloadUrl: json.downloadUrl,
        fileName: json.fileName,
        originalFileName: json.originalFileName || file.name,
        fileSize: Number(json.fileSize || file.size),
        sha256: String(json.sha256 || ''),
      }));
      setNotice({
        kind: 'ok',
        text: `Fișier încărcat cu succes: ${file.name} (${formatBytes(json.fileSize || file.size)}). Completează detaliile și apasă „Publică în Addon TV”.`,
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Eroare la încărcarea fișierului.',
      });
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const resetForm = () => {
    setForm({
      ...EMPTY_FORM,
      order: addons.length,
    });
  };

  const startEdit = (item: TvAddonItem) => {
    setNotice(null);
    setForm({
      id: item.id,
      name: item.name,
      type: item.type,
      category: item.category,
      version: item.version,
      platform: item.platform,
      description: item.description,
      installSteps: item.installSteps || '',
      changelog: item.changelog || '',
      downloadUrl: item.downloadUrl,
      fileName: item.fileName || '',
      originalFileName: item.originalFileName || '',
      fileSize: item.fileSize || 0,
      sha256: item.sha256 || '',
      iconUrl: item.iconUrl || '',
      featured: Boolean(item.featured),
      enabled: Boolean(item.enabled),
      order: item.order ?? 0,
      createdAt: item.createdAt,
    });
  };

  const handleSaveAddon = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);

    if (!form.name.trim()) {
      setNotice({ kind: 'err', text: 'Introdu numele addon-ului sau al aplicației.' });
      return;
    }
    if (!form.version.trim()) {
      setNotice({ kind: 'err', text: 'Introdu versiunea (ex: v1.0.0).' });
      return;
    }
    if (!form.platform.trim()) {
      setNotice({ kind: 'err', text: 'Introdu platforma / compatibilitatea.' });
      return;
    }
    if (!form.description.trim()) {
      setNotice({ kind: 'err', text: 'Adaugă o scurtă descriere.' });
      return;
    }
    if (!isSafeDownloadUrl(form.downloadUrl)) {
      setNotice({
        kind: 'err',
        text: 'Încarcă un fișier (.wgt, .apk, .zip etc.) sau introdu un link HTTPS valid.',
      });
      return;
    }

    setSaving(true);
    try {
      const isEditing = Boolean(form.id);
      const id = form.id || `addon_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

      const payload: Record<string, unknown> = {
        id,
        name: form.name.trim().slice(0, 160),
        type: form.type,
        category: form.category,
        version: form.version.trim().slice(0, 40),
        platform: form.platform.trim().slice(0, 160),
        description: form.description.trim().slice(0, 2000),
        downloadUrl: form.downloadUrl.trim().slice(0, 2000),
        featured: Boolean(form.featured),
        enabled: Boolean(form.enabled),
        order: Number.isFinite(form.order) ? form.order : addons.length,
        updatedAt: serverTimestamp(),
      };

      if (form.installSteps.trim()) {
        payload.installSteps = form.installSteps.trim().slice(0, 6000);
      }
      if (form.changelog.trim()) {
        payload.changelog = form.changelog.trim().slice(0, 3000);
      }
      if (form.fileName.trim()) {
        payload.fileName = form.fileName.trim().slice(0, 200);
      }
      if (form.originalFileName.trim()) {
        payload.originalFileName = form.originalFileName.trim().slice(0, 255);
      }
      if (form.fileSize > 0) {
        payload.fileSize = Math.round(form.fileSize);
      }
      if (form.sha256.trim()) {
        payload.sha256 = form.sha256.trim().slice(0, 128);
      }
      if (form.iconUrl.trim()) {
        payload.iconUrl = form.iconUrl.trim().slice(0, 2000);
      }

      if (isEditing && form.createdAt) {
        payload.createdAt = form.createdAt;
        await setDoc(doc(db, 'tvAddons', id), payload);
      } else {
        payload.createdAt = serverTimestamp();
        await setDoc(doc(db, 'tvAddons', id), payload);
      }
      triggerAdminCacheRefresh().catch(() => {});

      setNotice({
        kind: 'ok',
        text: isEditing
          ? `Pachetul „${form.name.trim()}” a fost actualizat.`
          : `Pachetul „${form.name.trim()}” a fost publicat în pagina Addon TV.`,
      });
      resetForm();
    } catch (err) {
      try {
        handleFirestoreError(err, form.id ? OperationType.UPDATE : OperationType.CREATE, 'tvAddons');
      } catch {
        // Handled cleanly
      }
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Nu s-a putut salva pachetul Addon TV.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (item: TvAddonItem) => {
    try {
      await updateDoc(doc(db, 'tvAddons', item.id), {
        enabled: !item.enabled,
        updatedAt: serverTimestamp(),
      });
      triggerAdminCacheRefresh().catch(() => {});
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Nu s-a putut schimba vizibilitatea.',
      });
    }
  };

  const handleDeleteAddon = async (item: TvAddonItem) => {
    setDeletingId(item.id);
    setNotice(null);
    try {
      await deleteDoc(doc(db, 'tvAddons', item.id));
      triggerAdminCacheRefresh().catch(() => {});
      if (item.fileName) {
        try {
          const token = await getIdToken();
          await fetch(`/api/admin/addons/file/${encodeURIComponent(item.fileName)}`, {
            method: 'DELETE',
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          });
        } catch {
          // Non-blocking cleanup of disk file
        }
      }
      if (form.id === item.id) {
        resetForm();
      }
      setNotice({ kind: 'ok', text: `Pachetul „${item.name}” a fost șters.` });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Nu s-a putut șterge pachetul.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  const renderTypeIcon = (type: TvAddonType) => {
    if (type === 'wgt') return <Tv className="w-4 h-4 text-[#38BDF8]" />;
    if (type === 'apk') return <Smartphone className="w-4 h-4 text-emerald-400" />;
    if (type === 'addon') return <Package className="w-4 h-4 text-violet-400" />;
    return <FileCode2 className="w-4 h-4 text-amber-400" />;
  };

  return (
    <div className="space-y-6">
      {/* KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)]">
          <p className="text-xs text-[var(--text-secondary)]">Total descărcări Addon TV</p>
          <p className="text-2xl font-bold mt-1 text-[#38BDF8] tabular-nums">
            {(downloadStats?.totalDownloads ?? 0).toLocaleString('ro-RO')}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
            Azi: {downloadStats?.downloadsToday ?? 0} · 7 zile: {downloadStats?.downloads7d ?? 0}
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)]">
          <p className="text-xs text-[var(--text-secondary)]">Samsung Smart TV (.wgt)</p>
          <p className="text-2xl font-bold mt-1 text-white tabular-nums">{stats.wgt}</p>
          <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
            Descărcări: {(downloadStats?.byType?.wgt ?? 0).toLocaleString('ro-RO')}
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)]">
          <p className="text-xs text-[var(--text-secondary)]">Android / TV (.apk)</p>
          <p className="text-2xl font-bold mt-1 text-emerald-400 tabular-nums">{stats.apk}</p>
          <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
            Descărcări: {(downloadStats?.byType?.apk ?? 0).toLocaleString('ro-RO')}
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)]">
          <p className="text-xs text-[var(--text-secondary)]">Pachete publicate</p>
          <p className="text-2xl font-bold mt-1 text-white tabular-nums">
            {stats.published}{' '}
            <span className="text-xs font-normal text-slate-400">/ {stats.total}</span>
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
            Descărcări 30 zile: {(downloadStats?.downloads30d ?? 0).toLocaleString('ro-RO')}
          </p>
        </div>
      </div>

      {/* Download Statistics Chart + Top Addons */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 p-5 rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#38BDF8]" />
                Statistici descărcări Addon TV (ultimele 14 zile)
              </h2>
              <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                Evoluție zilnică pe formate (.wgt Samsung TV, .apk Android TV și Addonuri)
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={loadingStats}
                onClick={fetchDownloadStats}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[11px] text-slate-200 hover:border-[#38BDF8] disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingStats ? 'animate-spin' : ''}`} />
                Actualizează
              </button>
              {(downloadStats?.totalDownloads ?? 0) > 0 && (
                <button
                  type="button"
                  disabled={resettingStats}
                  onClick={() => handleResetStats()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-500/10 border border-red-500/25 text-[11px] text-red-300 hover:bg-red-500/20 disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Resetează tot
                </button>
              )}
            </div>
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={downloadStats?.dailySeries14d || []}
                margin={{ top: 6, right: 8, left: -18, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#94A3B8', fontSize: 11 }}
                  axisLine={{ stroke: 'rgba(255,255,255,0.08)' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#94A3B8', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip content={<DownloadsTooltip />} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
                <Bar dataKey="wgt" name="Samsung .wgt" stackId="dl" fill="#38BDF8" radius={[0, 0, 0, 0]} />
                <Bar dataKey="apk" name="Android .apk" stackId="dl" fill="#10B981" radius={[0, 0, 0, 0]} />
                <Bar dataKey="addon" name="Addonuri / Altele" stackId="dl" fill="#8B5CF6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#38BDF8]" />
              Samsung .wgt ({downloadStats?.byType?.wgt ?? 0})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#10B981]" />
              Android .apk ({downloadStats?.byType?.apk ?? 0})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#8B5CF6]" />
              Addonuri ({(downloadStats?.byType?.addon ?? 0) + (downloadStats?.byType?.other ?? 0)})
            </span>
          </div>
        </div>

        {/* Top Downloaded Addons */}
        <div className="p-5 rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] space-y-3">
          <div>
            <h3 className="text-sm font-semibold">Top pachete descărcate</h3>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Clasament după numărul total de descărcări
            </p>
          </div>
          {topAddonsMerged.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              Nicio descărcare înregistrată încă.
            </p>
          ) : (
            <div className="divide-y divide-white/10">
              {topAddonsMerged.map((entry, idx) => (
                <div key={entry.addonId} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex items-center gap-2.5">
                    <span className="w-5 text-xs font-semibold text-slate-500 tabular-nums">
                      #{idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-white truncate">{entry.name}</p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {entry.type.toUpperCase()}
                        {entry.version ? ` · ${entry.version}` : ''} ·{' '}
                        {formatShortDateTime(entry.lastDownloadedAt)}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-[#38BDF8] tabular-nums shrink-0">
                    {entry.totalDownloads.toLocaleString('ro-RO')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {notice && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            notice.kind === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : 'bg-red-500/10 border-red-500/30 text-red-200'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Upload & Create / Edit Form */}
      <form
        onSubmit={handleSaveAddon}
        className="p-5 sm:p-6 rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">
              {form.id
                ? `Editează pachetul: ${form.name}`
                : 'Încarcă Addon TV, Samsung .wgt sau Android .apk'}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Poți urca fișierul direct pe server (.wgt, .apk, .xapk, .zip, .json, .ipk, .m3u — max 120 MB) sau poți introduce un link extern de descărcare.
            </p>
          </div>
          {form.id && (
            <button
              type="button"
              onClick={resetForm}
              className="px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:text-white"
            >
              Anulează editarea
            </button>
          )}
        </div>

        {/* File upload dropzone */}
        <div className="p-4 rounded-xl bg-[var(--bg-card)] border border-dashed border-white/15 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-medium text-white flex items-center gap-2">
              <Upload className="w-4 h-4 text-[#38BDF8]" />
              <span>Încarcă fișier direct din calculator</span>
            </div>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Formate acceptate: .wgt (Samsung Tizen), .apk / .xapk (Android TV), .zip, .json, .ipk, .m3u
            </p>
            {form.originalFileName && (
              <p className="text-[11px] text-emerald-400 flex items-center gap-1.5 pt-1">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Fișier asociat: {form.originalFileName} · {formatBytes(form.fileSize)}
                </span>
              </p>
            )}
          </div>
          <div className="shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".wgt,.apk,.xapk,.zip,.json,.ipk,.m3u,.m3u8"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFileUpload(file);
              }}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#38BDF8] text-[#090C12] text-xs font-semibold hover:bg-sky-300 disabled:opacity-50"
            >
              {uploading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Se încarcă...
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4" />
                  Selectează fișier (.wgt / .apk)
                </>
              )}
            </button>
          </div>
        </div>

        {/* Core Metadata Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <label className="space-y-1.5 block">
            <span className="text-xs text-[var(--text-secondary)]">Nume pachet / aplicație *</span>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="ex: SilTV Samsung Tizen App"
              className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
            />
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs text-[var(--text-secondary)]">Tip fișier *</span>
            <select
              value={form.type}
              onChange={(e) => {
                const nextType = e.target.value as TvAddonType;
                setForm({
                  ...form,
                  type: nextType,
                  category: inferCategoryFromType(nextType),
                  platform: defaultPlatformForType(nextType),
                });
              }}
              className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
            >
              {ADDON_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs text-[var(--text-secondary)]">Categorie *</span>
            <select
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value as TvAddonCategory })}
              className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
            >
              {ADDON_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs text-[var(--text-secondary)]">Versiune *</span>
            <input
              type="text"
              required
              value={form.version}
              onChange={(e) => setForm({ ...form, version: e.target.value })}
              placeholder="ex: v2.4.0"
              className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
            />
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs text-[var(--text-secondary)]">Platformă &amp; compatibilitate *</span>
            <input
              type="text"
              required
              value={form.platform}
              onChange={(e) => setForm({ ...form, platform: e.target.value })}
              placeholder="ex: Samsung Tizen 2019+ / Android TV 9+"
              className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
            />
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs text-[var(--text-secondary)]">Ordine afișare</span>
            <input
              type="number"
              value={form.order}
              onChange={(e) => setForm({ ...form, order: Number(e.target.value) || 0 })}
              className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="space-y-1.5 block">
            <span className="text-xs text-[var(--text-secondary)]">
              Link descărcare (auto-completat la upload sau link HTTPS extern) *
            </span>
            <input
              type="text"
              required
              value={form.downloadUrl}
              onChange={(e) => setForm({ ...form, downloadUrl: e.target.value })}
              placeholder="/api/addons/file/... sau https://..."
              className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs font-mono"
            />
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs text-[var(--text-secondary)]">URL Iconiță / Logo (opțional)</span>
            <input
              type="url"
              value={form.iconUrl}
              onChange={(e) => setForm({ ...form, iconUrl: e.target.value })}
              placeholder="https://.../icon.png"
              className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
            />
          </label>
        </div>

        <label className="space-y-1.5 block">
          <span className="text-xs text-[var(--text-secondary)]">Descriere *</span>
          <textarea
            rows={2}
            required
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="Descrie pe scurt ce oferă acest addon / aplicație TV (ex: suport complet telecomandă, EPG live, redare 4K)..."
            className="w-full p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
          />
        </label>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="space-y-1.5 block">
            <span className="text-xs text-[var(--text-secondary)]">
              Instrucțiuni de instalare (pas cu pas)
            </span>
            <textarea
              rows={4}
              value={form.installSteps}
              onChange={(e) => setForm({ ...form, installSteps: e.target.value })}
              placeholder={
                '1. Descarcă fișierul .wgt sau .apk\n2. Copiază-l pe stick USB sau instalează cu Tizen Studio / Downloader\n3. Autentifică-te cu contul tău SilTV'
              }
              className="w-full p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
            />
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs text-[var(--text-secondary)]">
              Noutăți versiune / Changelog (opțional)
            </span>
            <textarea
              rows={4}
              value={form.changelog}
              onChange={(e) => setForm({ ...form, changelog: e.target.value })}
              placeholder={
                '- Suport îmbunătățit pentru canale Sport HD\n- Optimizare viteză schimbare posturi\n- Corecții stabilitate Smart TV'
              }
              className="w-full p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[var(--border-subtle)]">
          <div className="flex flex-wrap items-center gap-5 text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.enabled}
                onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
                className="rounded border-white/20 bg-transparent accent-[#38BDF8]"
              />
              <span>Publicat (vizibil în Addon TV)</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.featured}
                onChange={(e) => setForm({ ...form, featured: e.target.checked })}
                className="rounded border-white/20 bg-transparent accent-[#38BDF8]"
              />
              <span>Recomandat (evidențiat sus)</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={saving || uploading}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#38BDF8] text-[#090C12] text-xs font-semibold hover:bg-sky-300 disabled:opacity-50"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Se salvează...
              </>
            ) : (
              <>
                <Plus className="w-4 h-4" />
                {form.id ? 'Salvează modificările' : 'Publică în Addon TV'}
              </>
            )}
          </button>
        </div>
      </form>

      {/* Existing Addons List */}
      <div className="p-5 sm:p-6 rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold">Pachete publicate ({filteredAddons.length})</h3>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(
              [
                { id: 'all', label: 'Toate' },
                { id: 'wgt', label: 'Samsung .wgt' },
                { id: 'apk', label: 'Android .apk' },
                { id: 'addon', label: 'Addonuri' },
                { id: 'other', label: 'Altele' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterType(tab.id)}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                  filterType === tab.id
                    ? 'bg-[#38BDF8] text-[#090C12]'
                    : 'bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredAddons.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--text-secondary)]">
            Nu există încă pachete în această categorie. Încarcă un fișier .wgt, .apk sau un addon folosind formularul de mai sus.
          </div>
        ) : (
          <div className="divide-y divide-white/10">
            {filteredAddons.map((item) => {
              const dl = getAddonDownloads(item);
              const isLocal = item.downloadUrl.startsWith('/api/addons/file/');
              const localParams = new URLSearchParams();
              if (item.originalFileName) localParams.set('name', item.originalFileName);
              localParams.set('addonId', item.id);
              const testHref = isLocal ? `${item.downloadUrl}?${localParams.toString()}` : item.downloadUrl;

              return (
                <div
                  key={item.id}
                  className="py-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[var(--bg-card)] border border-white/10 flex items-center justify-center shrink-0 overflow-hidden">
                      {item.iconUrl ? (
                        <img
                          src={item.iconUrl}
                          alt={item.name}
                          className="w-full h-full object-cover"
                          referrerPolicy="strict-origin-when-cross-origin"
                        />
                      ) : (
                        renderTypeIcon(item.type)
                      )}
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-white truncate">
                          {item.name}
                        </span>
                        {item.featured && (
                          <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400 shrink-0" />
                        )}
                        {!item.enabled && (
                          <span className="text-[11px] text-amber-300 font-medium">Ascuns</span>
                        )}
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                        {item.type.toUpperCase()} · {item.version} · {item.platform}
                        {item.fileSize ? ` · ${formatBytes(item.fileSize)}` : ''}
                        {` · ${dl.count.toLocaleString('ro-RO')} descărcări`}
                        {dl.lastAt ? ` (ultima: ${formatShortDateTime(dl.lastAt)})` : ''}
                      </p>
                      <p className="text-xs text-slate-400 line-clamp-2">{item.description}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isSafeDownloadUrl(item.downloadUrl) && (
                      <a
                        href={testHref}
                        download={item.originalFileName || undefined}
                        target={isLocal ? undefined : '_blank'}
                        rel={isLocal ? undefined : 'noopener noreferrer'}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-card)] border border-white/10 text-xs text-slate-200 hover:border-[#38BDF8]/60"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Test
                      </a>
                    )}
                    {dl.count > 0 && (
                      <button
                        type="button"
                        disabled={resettingStats}
                        onClick={() => handleResetStats(item.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-card)] border border-white/10 text-xs text-slate-300 hover:border-amber-400/60 disabled:opacity-50"
                        title="Resetează contorul de descărcări pentru acest pachet"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reset
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleToggleEnabled(item)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-card)] border border-white/10 text-xs text-slate-200 hover:border-white/30"
                      title={item.enabled ? 'Ascunde de utilizatori' : 'Publică'}
                    >
                      {item.enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      {item.enabled ? 'Vizibil' : 'Ascuns'}
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(item)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-card)] border border-white/10 text-xs text-slate-200 hover:border-[#38BDF8]"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Editează
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === item.id}
                      onClick={() => handleDeleteAddon(item)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/10 border border-red-500/25 text-xs text-red-300 hover:bg-red-500/20 disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Șterge
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
