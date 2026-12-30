import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import {
  DEFAULT_AUTH_PUBLIC,
  DEFAULT_BRANDING,
  DEFAULT_CMS_PAGES,
  DEFAULT_FEATURES,
  DEFAULT_LIMITS,
  DEFAULT_PAYMENTS,
  DEFAULT_TEXTS,
} from '@/lib/defaults';
import {
  fetchPublicBootstrap,
  getCachedPublicBootstrap,
  subscribePublicBootstrap,
  triggerAdminCacheRefresh,
  type PublicBootstrapData,
} from '@/lib/publicBootstrap';
import type {
  ActiveTheme,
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
  PaymentsConfig,
  SeasonalConfig,
  TextsConfig,
  ThemeConfig,
  ThemePreferenceMode,
} from '@/types/siltv';

const LOCAL_THEME_KEY = 'siltv_theme_preference_v1';

function extractTimestampMs(val: unknown): number {
  if (!val) return Date.now();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    if (!Number.isNaN(parsed)) return parsed;
  }
  if (typeof val === 'object' && val !== null) {
    if ('toMillis' in val) {
      const fn = (val as { toMillis?: () => number }).toMillis;
      if (typeof fn === 'function') {
        const ms = fn.call(val);
        if (Number.isFinite(ms)) return ms;
      }
    }
    if ('seconds' in val) {
      const sec = Number((val as { seconds?: number }).seconds);
      if (Number.isFinite(sec)) return sec * 1000;
    }
  }
  return Date.now();
}

function appendCacheBuster(url: string | undefined, version: number): string {
  const raw = (url || '').trim();
  if (!raw) return '';
  if (!/^https?:\/\//i.test(raw)) return raw;
  try {
    const parsed = new URL(raw);
    parsed.searchParams.set('v', String(version));
    return parsed.toString();
  } catch {
    const sep = raw.includes('?') ? '&' : '?';
    return `${raw}${sep}v=${version}`;
  }
}

function readStoredThemePreference(): ThemePreferenceMode {
  try {
    if (typeof localStorage === 'undefined') return 'auto';
    const raw = localStorage.getItem(LOCAL_THEME_KEY);
    if (raw === 'cinema' || raw === 'on-air' || raw === 'default' || raw === 'winter' || raw === 'auto') {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return 'auto';
}

function normalizeBrandingConfig(data?: Partial<BrandingConfig> | null): BrandingConfig {
  if (!data || typeof data !== 'object') return DEFAULT_BRANDING;
  const rawMenuOrder = (
    Array.isArray(data.menuOrder) && data.menuOrder.length > 0
      ? [...data.menuOrder]
      : [...DEFAULT_BRANDING.menuOrder]
  ).filter((k) => k !== 'series');
  if (!rawMenuOrder.includes('cartoons')) {
    const moviesIdx = rawMenuOrder.indexOf('movies');
    if (moviesIdx >= 0) {
      rawMenuOrder.splice(moviesIdx + 1, 0, 'cartoons');
    } else {
      rawMenuOrder.push('cartoons');
    }
  }
  const mergedLabels: Record<string, string> = {
    ...DEFAULT_BRANDING.menuLabels,
    ...(data.menuLabels || {}),
  };
  delete mergedLabels.series;
  if (
    !mergedLabels.movies ||
    /^filme(\s*(&|si|și)\s*desene)?$/i.test(String(mergedLabels.movies).trim())
  ) {
    mergedLabels.movies = 'Filme Online';
  }
  if (!mergedLabels.cartoons || !String(mergedLabels.cartoons).trim()) {
    mergedLabels.cartoons = 'Desene';
  }
  return {
    ...DEFAULT_BRANDING,
    ...data,
    menuOrder: rawMenuOrder,
    menuLabels: mergedLabels,
  };
}

function normalizeTextsConfig(incoming?: Partial<TextsConfig> | null): TextsConfig {
  if (!incoming || typeof incoming !== 'object') return DEFAULT_TEXTS;
  return {
    ...DEFAULT_TEXTS,
    ...incoming,
    strings: {
      ro: { ...DEFAULT_TEXTS.strings.ro, ...(incoming.strings?.ro || {}) },
      en: { ...DEFAULT_TEXTS.strings.en, ...(incoming.strings?.en || {}) },
      ...(incoming.strings || {}),
    },
  };
}

function normalizePaymentsConfig(incoming?: Partial<PaymentsConfig> | null): PaymentsConfig {
  if (!incoming || typeof incoming !== 'object') return DEFAULT_PAYMENTS;
  return {
    ...DEFAULT_PAYMENTS,
    ...incoming,
    methods: Array.isArray(incoming.methods) ? incoming.methods : DEFAULT_PAYMENTS.methods,
    plans: Array.isArray(incoming.plans) ? incoming.plans : DEFAULT_PAYMENTS.plans,
  };
}

interface AppConfigContextValue {
  branding: BrandingConfig;
  contactConfig: ContactConfig;
  donationsConfig: DonationsConfig;
  headerConfig: HeaderConfig;
  themeConfig: ThemeConfig;
  seasonalConfig: SeasonalConfig;
  texts: TextsConfig;
  authPublic: AuthPublicConfig;
  features: FeaturesConfig;
  limits: LimitsConfig;
  paymentsConfig: PaymentsConfig;
  pages: Record<string, CmsPageData>;
  defaultChannels: DefaultChannelData[];
  defaultCategories: DefaultCategoryData[];
  defaultEpgSources: DefaultEpgSourceData[];
  defaultMovies: DefaultMovieData[];
  defaultSeries: DefaultSeriesData[];
  logoSrc: string;
  firestoreWinterMode: boolean;
  localThemePreference: ThemePreferenceMode;
  activeTheme: ActiveTheme;
  setLocalThemePreference: (mode: ThemePreferenceMode) => void;
  toggleQuickTheme: () => void;
  updateFirestoreWinterMode: (enabled: boolean) => Promise<void>;
  savePaymentsConfig: (next: PaymentsConfig) => Promise<void>;
  refreshPublicConfig: () => Promise<void>;
  t: (key: string, fallback?: string) => string;
  configReady: boolean;
}

const AppConfigContext = createContext<AppConfigContextValue | null>(null);

export const AppConfigProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialBootstrap = useMemo(() => getCachedPublicBootstrap(), []);
  const initialData = initialBootstrap?.hydrated ? initialBootstrap.data : null;

  const [branding, setBranding] = useState<BrandingConfig>(() =>
    normalizeBrandingConfig(initialData?.config?.branding)
  );
  const [logoVersion, setLogoVersion] = useState<number>(() =>
    initialData?.config?.branding?.updatedAt
      ? extractTimestampMs(initialData.config.branding.updatedAt)
      : Date.now()
  );
  const [contactConfig, setContactConfig] = useState<ContactConfig>(
    () => (initialData?.config?.contact as ContactConfig) || {}
  );
  const [donationsConfig, setDonationsConfig] = useState<DonationsConfig>(
    () => (initialData?.config?.donations as DonationsConfig) || {}
  );
  const [headerConfig, setHeaderConfig] = useState<HeaderConfig>(
    () => (initialData?.config?.header as HeaderConfig) || {}
  );
  const [themeConfig, setThemeConfig] = useState<ThemeConfig>(
    () => (initialData?.config?.theme as ThemeConfig) || {}
  );
  const [seasonalConfig, setSeasonalConfig] = useState<SeasonalConfig>(
    () => (initialData?.config?.seasonal as SeasonalConfig) || {}
  );
  const [texts, setTexts] = useState<TextsConfig>(() =>
    normalizeTextsConfig(initialData?.config?.texts)
  );
  const [authPublic, setAuthPublic] = useState<AuthPublicConfig>(() => ({
    ...DEFAULT_AUTH_PUBLIC,
    ...(initialData?.config?.authPublic || {}),
  }));
  const [features, setFeatures] = useState<FeaturesConfig>(() => ({
    ...DEFAULT_FEATURES,
    ...(initialData?.config?.features || {}),
  }));
  const [limits, setLimits] = useState<LimitsConfig>(() => ({
    ...DEFAULT_LIMITS,
    ...(initialData?.config?.limits || {}),
  }));
  const [paymentsConfig, setPaymentsConfig] = useState<PaymentsConfig>(() =>
    normalizePaymentsConfig(initialData?.config?.payments)
  );
  const [pages, setPages] = useState<Record<string, CmsPageData>>(() => {
    const merged: Record<string, CmsPageData> = { ...DEFAULT_CMS_PAGES };
    if (Array.isArray(initialData?.configPages)) {
      initialData.configPages.forEach((p) => {
        if (p && p.slug) merged[p.slug] = p;
      });
    }
    return merged;
  });
  const [defaultChannels, setDefaultChannels] = useState<DefaultChannelData[]>(() =>
    Array.isArray(initialData?.defaultChannels) ? initialData.defaultChannels : []
  );
  const [defaultCategories, setDefaultCategories] = useState<DefaultCategoryData[]>(() =>
    Array.isArray(initialData?.defaultCategories) ? initialData.defaultCategories : []
  );
  const [defaultEpgSources, setDefaultEpgSources] = useState<DefaultEpgSourceData[]>(() =>
    Array.isArray(initialData?.defaultEpgSources) ? initialData.defaultEpgSources : []
  );
  const [defaultMovies, setDefaultMovies] = useState<DefaultMovieData[]>(() =>
    Array.isArray(initialData?.defaultMovies) ? initialData.defaultMovies : []
  );
  const [defaultSeries, setDefaultSeries] = useState<DefaultSeriesData[]>(() =>
    Array.isArray(initialData?.defaultSeries) ? initialData.defaultSeries : []
  );
  const [configReady, setConfigReady] = useState<boolean>(() => Boolean(initialData));

  const [localThemePreference, setLocalThemePreferenceState] = useState<ThemePreferenceMode>(
    readStoredThemePreference
  );

  const applyBootstrapToState = useCallback((data: PublicBootstrapData) => {
    const cfg = data.config || {};
    setBranding(normalizeBrandingConfig(cfg.branding));
    if (cfg.branding?.updatedAt) {
      setLogoVersion(extractTimestampMs(cfg.branding.updatedAt));
    }
    setContactConfig((cfg.contact as ContactConfig) || {});
    setDonationsConfig((cfg.donations as DonationsConfig) || {});
    setHeaderConfig((cfg.header as HeaderConfig) || {});
    setThemeConfig((cfg.theme as ThemeConfig) || {});
    setSeasonalConfig((cfg.seasonal as SeasonalConfig) || {});
    setTexts(normalizeTextsConfig(cfg.texts));
    setAuthPublic({ ...DEFAULT_AUTH_PUBLIC, ...(cfg.authPublic || {}) });
    setFeatures({ ...DEFAULT_FEATURES, ...(cfg.features || {}) });
    setLimits({ ...DEFAULT_LIMITS, ...(cfg.limits || {}) });
    setPaymentsConfig(normalizePaymentsConfig(cfg.payments));

    const mergedPages: Record<string, CmsPageData> = { ...DEFAULT_CMS_PAGES };
    if (Array.isArray(data.configPages)) {
      data.configPages.forEach((p) => {
        if (p && p.slug) mergedPages[p.slug] = p;
      });
    }
    setPages(mergedPages);

    const chList = Array.isArray(data.defaultChannels) ? [...data.defaultChannels] : [];
    chList.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    setDefaultChannels(chList);

    const catList = Array.isArray(data.defaultCategories) ? [...data.defaultCategories] : [];
    catList.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    setDefaultCategories(catList);

    setDefaultEpgSources(Array.isArray(data.defaultEpgSources) ? data.defaultEpgSources : []);

    const movList = Array.isArray(data.defaultMovies) ? [...data.defaultMovies] : [];
    movList.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    setDefaultMovies(movList);

    const serList = Array.isArray(data.defaultSeries) ? [...data.defaultSeries] : [];
    serList.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    setDefaultSeries(serList);
  }, []);

  // Load config and public catalog through the persistent server-side cache (0 Firestore reads per visitor)
  useEffect(() => {
    let active = true;

    const unsub = subscribePublicBootstrap((envelope) => {
      if (!active) return;
      if (envelope.hydrated) {
        applyBootstrapToState(envelope.data);
      }
      setConfigReady(true);
    });

    fetchPublicBootstrap()
      .then((envelope) => {
        if (!active) return;
        if (envelope.hydrated) {
          applyBootstrapToState(envelope.data);
        }
        setConfigReady(true);
      })
      .catch(() => {
        if (active) setConfigReady(true);
      });

    return () => {
      active = false;
      unsub();
    };
  }, [applyBootstrapToState]);

  const refreshPublicConfig = useCallback(async () => {
    const envelope = await fetchPublicBootstrap(true);
    if (envelope.hydrated) {
      applyBootstrapToState(envelope.data);
    }
    setConfigReady(true);
  }, [applyBootstrapToState]);

  const firestoreWinterMode = useMemo(() => {
    if (typeof features.winterMode === 'boolean') return features.winterMode;
    if (typeof seasonalConfig.winterMode === 'boolean') return seasonalConfig.winterMode;
    if (typeof seasonalConfig.snowEnabled === 'boolean') return seasonalConfig.snowEnabled;
    if (typeof themeConfig.winterMode === 'boolean') return themeConfig.winterMode;
    if (themeConfig.mode === 'winter' || themeConfig.activeTheme === 'winter') return true;
    return false;
  }, [features.winterMode, seasonalConfig, themeConfig]);

  const activeTheme: ActiveTheme = useMemo(() => {
    if (localThemePreference === 'winter') return 'winter';
    if (localThemePreference === 'default') return 'default';
    if (localThemePreference === 'cinema') return 'cinema';
    if (localThemePreference === 'on-air') return 'on-air';
    return firestoreWinterMode ? 'winter' : 'cinema';
  }, [localThemePreference, firestoreWinterMode]);

  const setLocalThemePreference = useCallback((mode: ThemePreferenceMode) => {
    setLocalThemePreferenceState(mode);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(LOCAL_THEME_KEY, mode);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const toggleQuickTheme = useCallback(() => {
    const order: ActiveTheme[] = ['cinema', 'on-air', 'default', 'winter'];
    const idx = order.indexOf(activeTheme);
    const next: ActiveTheme = order[(idx + 1) % order.length];
    setLocalThemePreference(next);
  }, [activeTheme, setLocalThemePreference]);

  const updateFirestoreWinterMode = useCallback(async (enabled: boolean) => {
    const uid = auth.currentUser?.uid || '';
    await setDoc(
      doc(db, 'config', 'features'),
      {
        section: 'features',
        winterMode: enabled,
        updatedAt: serverTimestamp(),
        ...(uid ? { updatedBy: uid } : {}),
      },
      { merge: true }
    );
    setFeatures((prev) => ({ ...prev, winterMode: enabled }));
    triggerAdminCacheRefresh().catch(() => {});
  }, []);

  const savePaymentsConfig = useCallback(async (next: PaymentsConfig) => {
    const uid = auth.currentUser?.uid || '';
    await setDoc(
      doc(db, 'config', 'payments'),
      {
        ...next,
        section: 'payments',
        updatedAt: serverTimestamp(),
        ...(uid ? { updatedBy: uid } : {}),
      },
      { merge: false }
    );
    setPaymentsConfig(normalizePaymentsConfig(next));
    triggerAdminCacheRefresh().catch(() => {});
  }, []);

  const logoSrc = useMemo(() => {
    const raw = branding.logoDataUrl || branding.logoUrl || '';
    return appendCacheBuster(raw, logoVersion);
  }, [branding.logoDataUrl, branding.logoUrl, logoVersion]);

  const faviconSrc = useMemo(() => {
    return appendCacheBuster(branding.faviconDataUrl, logoVersion);
  }, [branding.faviconDataUrl, logoVersion]);

  // Apply Cinema Dark / Winter Mode attributes, dynamic branding, title, and cache-busted favicon
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', activeTheme);
    root.style.setProperty('--radius-base', `${branding.borderRadiusPx || 12}px`);

    root.style.removeProperty('--bg-app');
    root.style.removeProperty('--bg-panel');
    root.style.removeProperty('--bg-card');
    root.style.removeProperty('--text-primary');

    const accent = branding.accentColor;
    const isLegacyBlue =
      !accent || accent.toLowerCase() === '#3b82f6' || accent.toLowerCase() === '#2563eb';
    if (activeTheme === 'cinema' || activeTheme === 'on-air') {
      root.style.removeProperty('--accent');
    } else {
      root.style.setProperty('--accent', isLegacyBlue ? '#38BDF8' : accent);
    }

    const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.content =
        activeTheme === 'cinema'
          ? '#1a1014'
          : activeTheme === 'on-air'
          ? '#14110e'
          : activeTheme === 'winter'
          ? '#07101C'
          : '#090C12';
    }

    if (branding.appName) {
      document.title = `${branding.appName} — Player IPTV`;
    }
    if (faviconSrc) {
      const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
      if (link) link.href = faviconSrc;
    }
  }, [activeTheme, branding, faviconSrc]);

  const t = useMemo(() => {
    const lang = texts.activeLanguage || 'ro';
    const dict = texts.strings?.[lang] || texts.strings?.ro || DEFAULT_TEXTS.strings.ro;
    return (key: string, fallback?: string) => dict[key] || DEFAULT_TEXTS.strings.ro[key] || fallback || key;
  }, [texts]);

  const contextValue = useMemo<AppConfigContextValue>(
    () => ({
      branding,
      contactConfig,
      donationsConfig,
      headerConfig,
      themeConfig,
      seasonalConfig,
      texts,
      authPublic,
      features,
      limits,
      paymentsConfig,
      pages,
      defaultChannels,
      defaultCategories,
      defaultEpgSources,
      defaultMovies,
      defaultSeries,
      logoSrc,
      firestoreWinterMode,
      localThemePreference,
      activeTheme,
      setLocalThemePreference,
      toggleQuickTheme,
      updateFirestoreWinterMode,
      savePaymentsConfig,
      refreshPublicConfig,
      t,
      configReady,
    }),
    [
      branding,
      contactConfig,
      donationsConfig,
      headerConfig,
      themeConfig,
      seasonalConfig,
      texts,
      authPublic,
      features,
      limits,
      paymentsConfig,
      pages,
      defaultChannels,
      defaultCategories,
      defaultEpgSources,
      defaultMovies,
      defaultSeries,
      logoSrc,
      firestoreWinterMode,
      localThemePreference,
      activeTheme,
      setLocalThemePreference,
      toggleQuickTheme,
      updateFirestoreWinterMode,
      savePaymentsConfig,
      refreshPublicConfig,
      t,
      configReady,
    ]
  );

  return (
    <AppConfigContext.Provider value={contextValue}>
      {children}
    </AppConfigContext.Provider>
  );
};

export function useAppConfig() {
  const ctx = useContext(AppConfigContext);
  if (!ctx) throw new Error('useAppConfig trebuie folosit în interiorul AppConfigProvider.');
  return ctx;
}
