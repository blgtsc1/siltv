import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { auth, db, testConnection } from '@/lib/firebase';
import {
  DEFAULT_AUTH_PUBLIC,
  DEFAULT_BRANDING,
  DEFAULT_CMS_PAGES,
  DEFAULT_FEATURES,
  DEFAULT_LIMITS,
  DEFAULT_PAYMENTS,
  DEFAULT_TEXTS,
} from '@/lib/defaults';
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
  if (typeof val === 'object' && val !== null && 'toMillis' in val) {
    const fn = (val as { toMillis?: () => number }).toMillis;
    if (typeof fn === 'function') {
      const ms = fn.call(val);
      if (Number.isFinite(ms)) return ms;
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
  t: (key: string, fallback?: string) => string;
  configReady: boolean;
}

const AppConfigContext = createContext<AppConfigContextValue | null>(null);

export const AppConfigProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [branding, setBranding] = useState<BrandingConfig>(DEFAULT_BRANDING);
  const [logoVersion, setLogoVersion] = useState<number>(() => Date.now());
  const [contactConfig, setContactConfig] = useState<ContactConfig>({});
  const [donationsConfig, setDonationsConfig] = useState<DonationsConfig>({});
  const [headerConfig, setHeaderConfig] = useState<HeaderConfig>({});
  const [themeConfig, setThemeConfig] = useState<ThemeConfig>({});
  const [seasonalConfig, setSeasonalConfig] = useState<SeasonalConfig>({});
  const [texts, setTexts] = useState<TextsConfig>(DEFAULT_TEXTS);
  const [authPublic, setAuthPublic] = useState<AuthPublicConfig>(DEFAULT_AUTH_PUBLIC);
  const [features, setFeatures] = useState<FeaturesConfig>(DEFAULT_FEATURES);
  const [limits, setLimits] = useState<LimitsConfig>(DEFAULT_LIMITS);
  const [paymentsConfig, setPaymentsConfig] = useState<PaymentsConfig>(DEFAULT_PAYMENTS);
  const [pages, setPages] = useState<Record<string, CmsPageData>>(DEFAULT_CMS_PAGES);
  const [defaultChannels, setDefaultChannels] = useState<DefaultChannelData[]>([]);
  const [defaultCategories, setDefaultCategories] = useState<DefaultCategoryData[]>([]);
  const [defaultEpgSources, setDefaultEpgSources] = useState<DefaultEpgSourceData[]>([]);
  const [defaultMovies, setDefaultMovies] = useState<DefaultMovieData[]>([]);
  const [defaultSeries, setDefaultSeries] = useState<DefaultSeriesData[]>([]);
  const [configReady, setConfigReady] = useState(false);

  const [localThemePreference, setLocalThemePreferenceState] = useState<ThemePreferenceMode>(
    readStoredThemePreference
  );

  // Live individual onSnapshot listeners for every document in config/*
  useEffect(() => {
    testConnection().catch(() => {});

    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        doc(db, 'config', 'branding'),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data() as Partial<BrandingConfig>;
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
            setBranding({
              ...DEFAULT_BRANDING,
              ...data,
              menuOrder: rawMenuOrder,
              menuLabels: mergedLabels,
            });
            setLogoVersion(extractTimestampMs(data.updatedAt));
          } else {
            setBranding(DEFAULT_BRANDING);
          }
          setConfigReady(true);
        },
        (err) => {
          console.warn('Nu s-a putut asculta config/branding:', err.message);
          setConfigReady(true);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'config', 'contact'),
        (snap) => {
          setContactConfig(snap.exists() ? (snap.data() as ContactConfig) : {});
        },
        () => {}
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'config', 'texts'),
        (snap) => {
          if (snap.exists()) {
            const incoming = snap.data() as Partial<TextsConfig>;
            setTexts({
              ...DEFAULT_TEXTS,
              ...incoming,
              strings: {
                ro: { ...DEFAULT_TEXTS.strings.ro, ...(incoming.strings?.ro || {}) },
                en: { ...DEFAULT_TEXTS.strings.en, ...(incoming.strings?.en || {}) },
                ...(incoming.strings || {}),
              },
            });
          } else {
            setTexts(DEFAULT_TEXTS);
          }
        },
        () => {}
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'config', 'features'),
        (snap) => {
          if (snap.exists()) {
            const incoming = snap.data() as Partial<FeaturesConfig>;
            setFeatures({ ...DEFAULT_FEATURES, ...incoming });
          } else {
            setFeatures(DEFAULT_FEATURES);
          }
          setConfigReady(true);
        },
        (err) => {
          console.warn('Nu s-a putut asculta config/features:', err.message);
          setConfigReady(true);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'config', 'donations'),
        (snap) => {
          setDonationsConfig(snap.exists() ? (snap.data() as DonationsConfig) : {});
        },
        () => {}
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'config', 'header'),
        (snap) => {
          setHeaderConfig(snap.exists() ? (snap.data() as HeaderConfig) : {});
        },
        () => {}
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'config', 'theme'),
        (snap) => {
          setThemeConfig(snap.exists() ? (snap.data() as ThemeConfig) : {});
        },
        () => {}
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'config', 'seasonal'),
        (snap) => {
          setSeasonalConfig(snap.exists() ? (snap.data() as SeasonalConfig) : {});
        },
        () => {}
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'config', 'authPublic'),
        (snap) => {
          if (snap.exists()) {
            setAuthPublic({ ...DEFAULT_AUTH_PUBLIC, ...(snap.data() as Partial<AuthPublicConfig>) });
          }
        },
        () => {}
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'config', 'limits'),
        (snap) => {
          if (snap.exists()) {
            setLimits({ ...DEFAULT_LIMITS, ...(snap.data() as Partial<LimitsConfig>) });
          }
        },
        () => {}
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'config', 'payments'),
        (snap) => {
          if (snap.exists()) {
            const incoming = snap.data() as Partial<PaymentsConfig>;
            setPaymentsConfig({
              ...DEFAULT_PAYMENTS,
              ...incoming,
              methods: Array.isArray(incoming.methods) ? incoming.methods : DEFAULT_PAYMENTS.methods,
              plans: Array.isArray(incoming.plans) ? incoming.plans : DEFAULT_PAYMENTS.plans,
            });
          } else {
            setPaymentsConfig(DEFAULT_PAYMENTS);
          }
        },
        () => {}
      )
    );

    const pagesQuery = query(collection(db, 'configPages'), where('published', '==', true));
    unsubs.push(
      onSnapshot(
        pagesQuery,
        (snap) => {
          const merged: Record<string, CmsPageData> = { ...DEFAULT_CMS_PAGES };
          snap.forEach((docSnap) => {
            const p = docSnap.data() as CmsPageData;
            if (p && p.slug) merged[p.slug] = p;
          });
          setPages(merged);
        },
        () => {}
      )
    );

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, []);

  // Load enabled admin-curated channels, categories, EPG, movies, and series for all viewers
  useEffect(() => {
    const chQ = query(collection(db, 'defaultChannels'), where('enabled', '==', true));
    const unsubCh = onSnapshot(
      chQ,
      (snap) => {
        const list: DefaultChannelData[] = [];
        snap.forEach((d) => list.push(d.data() as DefaultChannelData));
        list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        setDefaultChannels(list);
      },
      () => setDefaultChannels([])
    );

    const catQ = query(collection(db, 'defaultCategories'), where('hidden', '==', false));
    const unsubCat = onSnapshot(
      catQ,
      (snap) => {
        const list: DefaultCategoryData[] = [];
        snap.forEach((d) => list.push(d.data() as DefaultCategoryData));
        list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        setDefaultCategories(list);
      },
      () => setDefaultCategories([])
    );

    const epgQ = query(collection(db, 'defaultEpgSources'), where('enabled', '==', true));
    const unsubEpg = onSnapshot(
      epgQ,
      (snap) => {
        const list: DefaultEpgSourceData[] = [];
        snap.forEach((d) => list.push(d.data() as DefaultEpgSourceData));
        setDefaultEpgSources(list);
      },
      () => setDefaultEpgSources([])
    );

    const movQ = query(collection(db, 'defaultMovies'), where('enabled', '==', true));
    const unsubMov = onSnapshot(
      movQ,
      (snap) => {
        const list: DefaultMovieData[] = [];
        snap.forEach((d) => list.push(d.data() as DefaultMovieData));
        list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        setDefaultMovies(list);
      },
      () => setDefaultMovies([])
    );

    const serQ = query(collection(db, 'defaultSeries'), where('enabled', '==', true));
    const unsubSer = onSnapshot(
      serQ,
      (snap) => {
        const list: DefaultSeriesData[] = [];
        snap.forEach((d) => list.push(d.data() as DefaultSeriesData));
        list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        setDefaultSeries(list);
      },
      () => setDefaultSeries([])
    );

    return () => {
      unsubCh();
      unsubCat();
      unsubEpg();
      unsubMov();
      unsubSer();
    };
  }, []);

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

    // Always let CSS [data-theme="winter"] and Cinema Dark tokens govern surfaces cleanly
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
