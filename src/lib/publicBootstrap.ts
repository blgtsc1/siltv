import { auth } from '@/lib/firebase';
import type {
  AuthPublicConfig,
  BrandingConfig,
  CmsPageData,
  ContactConfig,
  DefaultCategoryData,
  DefaultChannelData,
  DefaultEpgSourceData,
  DefaultMovieData,
  DefaultSeriesData,
  DonationsConfig,
  FeaturesConfig,
  HeaderConfig,
  LimitsConfig,
  MediaReviewItem,
  PaymentsConfig,
  PushNotificationItem,
  SeasonalConfig,
  TextsConfig,
  ThemeConfig,
  TvAddonItem,
} from '@/types/siltv';

const STORAGE_KEY = 'siltv_public_bootstrap_v1';
const MIN_REFETCH_INTERVAL_MS = 15_000;
const ADMIN_REFRESH_DEBOUNCE_MS = 800;

export interface PublicBootstrapConfigMap {
  branding?: Partial<BrandingConfig>;
  contact?: Partial<ContactConfig>;
  texts?: Partial<TextsConfig>;
  features?: Partial<FeaturesConfig>;
  donations?: Partial<DonationsConfig>;
  header?: Partial<HeaderConfig>;
  theme?: Partial<ThemeConfig>;
  seasonal?: Partial<SeasonalConfig>;
  authPublic?: Partial<AuthPublicConfig>;
  limits?: Partial<LimitsConfig>;
  payments?: Partial<PaymentsConfig>;
  [key: string]: unknown;
}

export interface PublicBootstrapData {
  config: PublicBootstrapConfigMap;
  configPages: CmsPageData[];
  defaultChannels: DefaultChannelData[];
  defaultCategories: DefaultCategoryData[];
  defaultEpgSources: DefaultEpgSourceData[];
  defaultMovies: DefaultMovieData[];
  defaultSeries: DefaultSeriesData[];
  tvAddons: TvAddonItem[];
  mediaReviews: MediaReviewItem[];
  pushNotifications: PushNotificationItem[];
}

export interface PublicBootstrapEnvelope {
  ok: boolean;
  version: string;
  fetchedAt: number;
  hydrated: boolean;
  degraded: boolean;
  source?: string;
  data: PublicBootstrapData;
}

type BootstrapListener = (envelope: PublicBootstrapEnvelope) => void;

const EMPTY_BOOTSTRAP_DATA: PublicBootstrapData = {
  config: {},
  configPages: [],
  defaultChannels: [],
  defaultCategories: [],
  defaultEpgSources: [],
  defaultMovies: [],
  defaultSeries: [],
  tvAddons: [],
  mediaReviews: [],
  pushNotifications: [],
};

let memoryEnvelope: PublicBootstrapEnvelope | null = null;
let diskReadAttempted = false;
let lastNetworkFetchAt = 0;
let inFlightFetch: Promise<PublicBootstrapEnvelope> | null = null;
let adminRefreshTimer: number | null = null;
let adminRefreshWaiters: Array<{ resolve: (ok: boolean) => void }> = [];

const listeners = new Set<BootstrapListener>();

function normalizeEnvelopeData(raw: unknown): PublicBootstrapData {
  const obj = raw && typeof raw === 'object' ? (raw as Partial<PublicBootstrapData>) : {};
  return {
    config: obj.config && typeof obj.config === 'object' ? obj.config : {},
    configPages: Array.isArray(obj.configPages) ? obj.configPages : [],
    defaultChannels: Array.isArray(obj.defaultChannels) ? obj.defaultChannels : [],
    defaultCategories: Array.isArray(obj.defaultCategories) ? obj.defaultCategories : [],
    defaultEpgSources: Array.isArray(obj.defaultEpgSources) ? obj.defaultEpgSources : [],
    defaultMovies: Array.isArray(obj.defaultMovies) ? obj.defaultMovies : [],
    defaultSeries: Array.isArray(obj.defaultSeries) ? obj.defaultSeries : [],
    tvAddons: Array.isArray(obj.tvAddons) ? obj.tvAddons : [],
    mediaReviews: Array.isArray(obj.mediaReviews) ? obj.mediaReviews : [],
    pushNotifications: Array.isArray(obj.pushNotifications) ? obj.pushNotifications : [],
  };
}

function readFromLocalStorage(): PublicBootstrapEnvelope | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PublicBootstrapEnvelope>;
    if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.data !== 'object') {
      return null;
    }
    return {
      ok: true,
      version: String(parsed.version || parsed.fetchedAt || '0'),
      fetchedAt: Number(parsed.fetchedAt || 0),
      hydrated: Boolean(parsed.hydrated),
      degraded: Boolean(parsed.degraded),
      source: 'localStorage',
      data: normalizeEnvelopeData(parsed.data),
    };
  } catch {
    return null;
  }
}

function writeToLocalStorage(envelope: PublicBootstrapEnvelope): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: envelope.version,
        fetchedAt: envelope.fetchedAt,
        hydrated: envelope.hydrated,
        degraded: false,
        data: envelope.data,
      })
    );
  } catch {
    // Storage quota full or unavailable
  }
}

function notifyListeners(envelope: PublicBootstrapEnvelope): void {
  listeners.forEach((fn) => {
    try {
      fn(envelope);
    } catch {
      // Isolate listener errors
    }
  });
}

export function getCachedPublicBootstrap(): PublicBootstrapEnvelope | null {
  if (!memoryEnvelope && !diskReadAttempted) {
    diskReadAttempted = true;
    memoryEnvelope = readFromLocalStorage();
  }
  return memoryEnvelope;
}

export function subscribePublicBootstrap(listener: BootstrapListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function buildFallbackEnvelope(): PublicBootstrapEnvelope {
  return {
    ok: true,
    version: '0',
    fetchedAt: 0,
    hydrated: false,
    degraded: true,
    source: 'fallback',
    data: EMPTY_BOOTSTRAP_DATA,
  };
}

export async function fetchPublicBootstrap(force = false): Promise<PublicBootstrapEnvelope> {
  const existing = getCachedPublicBootstrap();
  const now = Date.now();

  if (!force && inFlightFetch) {
    return inFlightFetch;
  }
  if (!force && existing && lastNetworkFetchAt > 0 && now - lastNetworkFetchAt < MIN_REFETCH_INTERVAL_MS) {
    return existing;
  }

  const run = (async (): Promise<PublicBootstrapEnvelope> => {
    try {
      const res = await fetch('/api/public/bootstrap', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: force ? 'no-store' : 'default',
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = (await res.json()) as Partial<PublicBootstrapEnvelope>;
      if (!json || !json.ok || !json.data) {
        throw new Error('Invalid bootstrap payload');
      }
      lastNetworkFetchAt = Date.now();

      const incoming: PublicBootstrapEnvelope = {
        ok: true,
        version: String(json.version || json.fetchedAt || '0'),
        fetchedAt: Number(json.fetchedAt || 0),
        hydrated: Boolean(json.hydrated),
        degraded: Boolean(json.degraded),
        source: typeof json.source === 'string' ? json.source : 'server',
        data: normalizeEnvelopeData(json.data),
      };

      if (incoming.hydrated) {
        memoryEnvelope = incoming;
        writeToLocalStorage(incoming);
        notifyListeners(incoming);
        return incoming;
      }

      // Server is degraded / unhydrated (e.g., Firestore 429 on cold boot): preserve localStorage cache if any
      if (existing && existing.hydrated) {
        return existing;
      }
      memoryEnvelope = incoming;
      notifyListeners(incoming);
      return incoming;
    } catch {
      lastNetworkFetchAt = Date.now();
      const fallback = existing || buildFallbackEnvelope();
      if (!existing) {
        notifyListeners(fallback);
      }
      return fallback;
    } finally {
      inFlightFetch = null;
    }
  })();

  inFlightFetch = run;
  return run;
}

export async function fetchNotificationsOnly(): Promise<PushNotificationItem[] | null> {
  try {
    const res = await fetch('/api/public/bootstrap?section=notifications', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      ok?: boolean;
      hydrated?: boolean;
      data?: { pushNotifications?: PushNotificationItem[] };
    };
    if (!json?.ok || !json.hydrated || !Array.isArray(json.data?.pushNotifications)) {
      return null;
    }
    const list = json.data.pushNotifications;
    const existing = getCachedPublicBootstrap();
    if (existing && existing.hydrated) {
      const updated: PublicBootstrapEnvelope = {
        ...existing,
        data: {
          ...existing.data,
          pushNotifications: list,
        },
      };
      memoryEnvelope = updated;
      writeToLocalStorage(updated);
      notifyListeners(updated);
    }
    return list;
  } catch {
    return null;
  }
}

async function resolveBearerToken(explicitToken?: string | null): Promise<string | null> {
  if (explicitToken) return explicitToken;
  try {
    const user = auth.currentUser;
    if (!user) return null;
    return await user.getIdToken();
  } catch {
    return null;
  }
}

export function triggerAdminCacheRefresh(token?: string | null): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    adminRefreshWaiters.push({ resolve });
    if (adminRefreshTimer !== null) {
      window.clearTimeout(adminRefreshTimer);
    }
    adminRefreshTimer = window.setTimeout(async () => {
      adminRefreshTimer = null;
      const waiters = adminRefreshWaiters;
      adminRefreshWaiters = [];

      let ok = false;
      try {
        const bearer = await resolveBearerToken(token);
        if (bearer) {
          const res = await fetch('/api/admin/cache/refresh', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${bearer}`,
              'Content-Type': 'application/json',
            },
          });
          ok = res.ok;
          if (ok) {
            await fetchPublicBootstrap(true);
          }
        }
      } catch {
        ok = false;
      }
      waiters.forEach((w) => w.resolve(ok));
    }, ADMIN_REFRESH_DEBOUNCE_MS);
  });
}

export async function triggerReviewsCacheRefresh(
  token?: string | null
): Promise<MediaReviewItem[] | null> {
  try {
    const bearer = await resolveBearerToken(token);
    if (!bearer) return null;
    const res = await fetch('/api/public/reviews/refresh', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bearer}`,
        'Content-Type': 'application/json',
      },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      ok?: boolean;
      refreshed?: boolean;
      mediaReviews?: MediaReviewItem[];
    };
    if (json?.ok && Array.isArray(json.mediaReviews)) {
      const existing = getCachedPublicBootstrap();
      const base = existing || buildFallbackEnvelope();
      const updated: PublicBootstrapEnvelope = {
        ...base,
        version: String(Date.now()),
        data: {
          ...base.data,
          mediaReviews: json.mediaReviews,
        },
      };
      memoryEnvelope = updated;
      if (updated.hydrated) {
        writeToLocalStorage(updated);
      }
      notifyListeners(updated);
      return json.mediaReviews;
    }
    return null;
  } catch {
    return null;
  }
}
