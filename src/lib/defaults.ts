import type {
  AuthPublicConfig,
  BrandingConfig,
  ChannelItem,
  CmsPageData,
  FeaturesConfig,
  LimitsConfig,
  PaymentsConfig,
  TextsConfig,
  UserPreferences,
} from '@/types/siltv';

export const DEFAULT_ADMIN_EMAIL = (import.meta.env.VITE_ADMIN_EMAIL || '').trim().toLowerCase();

export const DEFAULT_DISPOSABLE_DOMAINS = [
  'mailinator.com',
  'tempmail.com',
  '10minutemail.com',
  'guerrillamail.com',
  'yopmail.com',
  'trashmail.com',
  'throwawaymail.com',
  'fakeinbox.com',
  'getnada.com',
  'sharklasers.com',
];

export const DEFAULT_BRANDING: BrandingConfig = {
  section: 'branding',
  appName: 'SilTV',
  slogan: 'Contul tău, pe toate dispozitivele.',
  logoDataUrl: '',
  faviconDataUrl: '',
  authBackgroundUrl: '',
  accentColor: '#38BDF8',
  bgColor: '#090C12',
  panelColor: '#0D111A',
  textColor: '#F1F5F9',
  borderRadiusPx: 12,
  fontSizeScale: 1,
  defaultTheme: 'dark',
  menuOrder: ['home', 'live', 'movies', 'cartoons', 'epg', 'addons', 'favorites', 'search', 'contact', 'settings'],
  hiddenMenuItems: [],
  menuLabels: {
    home: 'Acasă',
    live: 'Live TV',
    movies: 'Filme Online',
    cartoons: 'Desene',
    epg: 'Ghid EPG',
    addons: 'Addon TV',
    favorites: 'Favorite',
    search: 'Căutare',
    contact: 'Contact',
    settings: 'Setări',
  },
  homeRows: [
    { id: 'continue', title: 'Continuă să urmărești', visible: true, itemsCount: 12 },
    { id: 'watchlist', title: 'Lista de vizionare', visible: true, itemsCount: 12 },
    { id: 'recentChannels', title: 'Canale recente', visible: true, itemsCount: 12 },
    { id: 'recentAdded', title: 'Adăugate recent', visible: true, itemsCount: 16 },
  ],
};

export const DEFAULT_TEXTS_RO: Record<string, string> = {
  'auth.leftTitle': 'Contul tău, pe toate dispozitivele.',
  'auth.leftSubtitle': 'Organizează-ți propriile surse IPTV într-un player rapid, sigur și adaptat pentru desktop, telefon și TV.',
  'auth.benefit1': 'Liste și favorite sincronizate',
  'auth.benefit2': 'Continui de unde ai rămas',
  'auth.benefit3': 'Mai multe profile cu control parental',
  'auth.disclaimer': 'SilTV este doar un player. Nu include și nu oferă conținut.',
  'auth.loginTab': 'Autentificare',
  'auth.registerTab': 'Creează cont',
  'auth.googleBtn': 'Continuă cu Google',
  'auth.orEmail': 'sau cu email',
  'auth.forgotLink': 'Ai uitat parola?',
  'pending.badge': 'CONT ÎN AȘTEPTARE',
  'pending.title': 'Aproape gata. Contul tău așteaptă aprobarea.',
  'pending.subtitle': 'Un administrator verifică cererea ta. Vei primi acces imediat ce contul este aprobat.',
  'home.welcomeTitle': 'Bine ai venit în SilTV',
  'home.welcomeSubtitle': 'SilTV este doar un player IPTV și nu include conținut. Adaugă propria ta listă M3U sau cont Xtream Codes pentru a începe.',
  'home.addListBtn': 'Adaugă o listă',
  'player.errorMessage': 'Streamul nu poate fi redat. Cauze posibile: link expirat, blocat de CORS, format nesuportat sau conținut cu DRM.',
  'about.legal': 'SilTV este doar un player. Nu include și nu oferă conținut. Folosește doar surse la care ai drept de acces.',
};

export const DEFAULT_TEXTS_EN: Record<string, string> = {
  'auth.leftTitle': 'Your account, on every device.',
  'auth.leftSubtitle': 'Organize your own IPTV sources in a fast, secure player built for desktop, mobile, and TV.',
  'auth.benefit1': 'Synced playlists and favorites',
  'auth.benefit2': 'Continue where you left off',
  'auth.benefit3': 'Multiple profiles with parental control',
  'auth.disclaimer': 'SilTV is only a player. It does not include or provide content.',
  'auth.loginTab': 'Sign in',
  'auth.registerTab': 'Create account',
  'auth.googleBtn': 'Continue with Google',
  'auth.orEmail': 'or with email',
  'auth.forgotLink': 'Forgot password?',
  'pending.badge': 'PENDING APPROVAL',
  'pending.title': 'Almost ready. Your account is awaiting approval.',
  'pending.subtitle': 'An administrator is reviewing your request. Access will be granted once approved.',
  'home.welcomeTitle': 'Welcome to SilTV',
  'home.welcomeSubtitle': 'SilTV is only an IPTV player and does not include content. Add your own M3U list or Xtream Codes account to begin.',
  'home.addListBtn': 'Add playlist',
  'player.errorMessage': 'Stream cannot be played. Possible causes: expired link, CORS block, unsupported format, or DRM content.',
  'about.legal': 'SilTV is only a player. It does not include or provide content. Only use sources you have the right to access.',
};

export const DEFAULT_TEXTS: TextsConfig = {
  section: 'texts',
  activeLanguage: 'ro',
  availableLanguages: ['ro', 'en'],
  strings: {
    ro: DEFAULT_TEXTS_RO,
    en: DEFAULT_TEXTS_EN,
  },
};

export const DEFAULT_AUTH_PUBLIC: AuthPublicConfig = {
  section: 'authPublic',
  googleEnabled: true,
  emailPasswordEnabled: true,
  minPasswordLength: 8,
  requireEmailVerification: true,
  turnstileEnabled: Boolean(import.meta.env.VITE_TURNSTILE_SITE_KEY),
  turnstileSiteKey: import.meta.env.VITE_TURNSTILE_SITE_KEY || '',
  registrationEnabled: true,
  manualApprovalRequired: true,
  autoApproveVerified: false,
  allowedEmailDomains: [],
  blockedEmailDomains: [],
  disposableDomains: DEFAULT_DISPOSABLE_DOMAINS,
  blockedIps: [],
  maxAccounts: 10000,
  maxLoginAttemptsPerHour: 5,
  emailTemplates: {
    welcome: {
      subject: 'Bun venit în SilTV — Confirmă adresa de email',
      body: 'Salut {{nume}},\n\nContul tău SilTV ({{email}}) a fost creat și așteaptă verificarea și aprobarea administratorului.',
    },
    approved: {
      subject: 'Contul tău SilTV a fost aprobat',
      body: 'Salut {{nume}},\n\nContul tău SilTV ({{email}}) a fost aprobat. Te poți autentifica acum pentru a-ți adăuga listele.',
    },
    rejected: {
      subject: 'Actualizare cerere cont SilTV',
      body: 'Salut {{nume}},\n\nCererea pentru contul {{email}} nu a putut fi aprobată în acest moment.',
    },
    reset: {
      subject: 'Resetare parolă SilTV',
      body: 'Salut {{nume}},\n\nAi solicitat resetarea parolei pentru contul {{email}}.',
    },
  },
};

export const DEFAULT_FEATURES: FeaturesConfig = {
  section: 'features',
  liveTv: true,
  movies: true,
  series: false,
  epg: true,
  catchup: true,
  proxy: true,
  parentalControl: true,
  multiProfile: true,
  listSync: true,
  winterMode: false,
  maintenanceMode: false,
  maintenanceMessage: 'SilTV este momentan în mentenanță programată. Revenim în scurt timp.',
  announcementBanner: {
    enabled: false,
    text: '',
    color: '#38BDF8',
    startDate: '',
    endDate: '',
    dismissible: true,
  },
  pendingCustomMessage: '',
};

export const DEFAULT_LIMITS: LimitsConfig = {
  section: 'limits',
  maxListsPerUser: 20,
  maxChannelsPerUser: 100000,
  minRefreshMinutes: 15,
  proxyRequestsPerMinute: 180,
  proxyMaxBytes: 25 * 1024 * 1024,
  proxyAllowedDomains: [],
  proxyBlockedDomains: [],
  proxyTimeoutMs: 15000,
  proxyUserAgent: 'SilTV-Player/1.0',
};

export const DEFAULT_PAYMENTS: PaymentsConfig = {
  section: 'payments',
  previewSeconds: 20,
  requireAccountForFull: true,
  requirePaymentForFull: true,
  currency: 'EUR',
  defaultPriceLabel: '5 EUR / lună',
  activationNote:
    'După efectuarea plății, apasă „Am efectuat plata” și administratorul îți va activa contul în cel mai scurt timp. Vei primi confirmarea pe email.',
  methods: [
    {
      id: 'method_stripe',
      type: 'stripe',
      name: 'Card Bancar (Stripe)',
      description: 'Plată securizată online cu card Visa, Mastercard sau Apple/Google Pay.',
      paymentUrl: '',
      accountDetails: 'Configurează linkul Stripe Payment Link sau cheia STRIPE_SECRET_KEY în panoul de administrare.',
      priceLabel: '5 EUR / lună',
      enabled: true,
      order: 0,
    },
    {
      id: 'method_paypal',
      type: 'paypal',
      name: 'PayPal',
      description: 'Plată rapidă și sigură prin contul tău PayPal.',
      paymentUrl: '',
      accountDetails: 'Configurează linkul PayPal.me sau adresa de email PayPal în panoul de administrare.',
      priceLabel: '5 EUR / lună',
      enabled: true,
      order: 1,
    },
  ],
  plans: [
    {
      id: 'plan_1m',
      name: 'Abonament 1 Lună',
      price: '5 EUR',
      amountCents: 500,
      durationDays: 30,
      description: 'Acces nelimitat la toate canalele Live TV, Filme Online, Desene și Ghid EPG timp de 30 de zile.',
      highlighted: false,
      enabled: true,
    },
    {
      id: 'plan_3m',
      name: 'Abonament 3 Luni',
      price: '13 EUR',
      amountCents: 1300,
      durationDays: 90,
      description: 'Cel mai popular — 90 de zile acces complet pe toate dispozitivele.',
      highlighted: true,
      enabled: true,
    },
    {
      id: 'plan_12m',
      name: 'Abonament 1 An',
      price: '45 EUR',
      amountCents: 4500,
      durationDays: 365,
      description: 'Acces complet timp de 12 luni cu cel mai bun preț lunar.',
      highlighted: false,
      enabled: true,
    },
  ],
};

export const DEFAULT_CMS_PAGES: Record<string, CmsPageData> = {
  terms: {
    slug: 'terms',
    title: 'Termeni de utilizare',
    published: true,
    markdownContent: `## 1. Natura serviciului
**SilTV** este exclusiv un player multimedia și un organizator de liste personale (M3U, M3U8, Xtream Codes, XMLTV). Aplicația **nu găzduiește, nu transmite, nu vinde și nu oferă niciun fel de conținut video sau audio**.

## 2. Responsabilitatea utilizatorului
Utilizatorul este singurul responsabil pentru sursele adăugate în cont și garantează că deține dreptul legal de a accesa acele streamuri.

## 3. Conturi și aprobare
Accesul necesită un cont verificat și aprobat de administrator. Administratorii pot suspenda sau bloca conturile care încalcă acești termeni.`,
  },
  privacy: {
    slug: 'privacy',
    title: 'Politica de confidențialitate',
    published: true,
    markdownContent: `## 1. Date colectate
Colectăm exclusiv adresa de email, numele afișat, starea aprobării și preferințele de utilizare necesare autentificării și sincronizării între dispozitive.

## 2. Stocarea listelor și datelor media
Listele mari de canale, filme, seriale și ghidul EPG sunt stocate local în browserul tău (IndexedDB). Dacă activezi sincronizarea în cont, poți cripta datele de acces ale listelor cu o frază secretă cunoscută doar de tine.

## 3. Ștergerea datelor
Poți șterge oricând contul și toate datele asociate din pagina **Setări**.`,
  },
  about: {
    slug: 'about',
    title: 'Despre SilTV',
    published: true,
    markdownContent: `**SilTV** este doar un player. Nu include și nu oferă conținut. Folosește doar surse la care ai drept de acces.

Creat pentru redare rapidă HLS, MPEG-TS și VOD pe desktop, tabletă, telefon și televizor.`,
  },
  contact: {
    slug: 'contact',
    title: 'Contact',
    published: true,
    markdownContent: `Pentru întrebări legate de aprobarea contului sau suport tehnic, contactează administratorul platformei prin adresa configurată în sistem.`,
  },
};

export const DEFAULT_PREFERENCES: Omit<UserPreferences, 'uid'> = {
  theme: 'dark',
  accentColor: '#38BDF8',
  uiScale: 'normal',
  resumeLastChannel: true,
  lastChannelId: '',
  proxyMode: 'auto',
  epgOffsetHours: 0,
  hiddenCategories: [],
  categoryAliases: {},
  categoryOrder: [],
  updatedAt: 0,
};

export const DEMO_CHANNELS: ChannelItem[] = [
  {
    id: 'demo_mux_bbb',
    sourceId: 'demo',
    name: 'Mux Big Buck Bunny (HLS Demo)',
    number: 1,
    logo: '',
    group: 'Demo Public',
    url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    tvgId: 'demo.mux',
    isHd: true,
  },
  {
    id: 'demo_apple_bipbop',
    sourceId: 'demo',
    name: 'Apple BipBop Advanced (fMP4 HLS)',
    number: 2,
    logo: '',
    group: 'Demo Public',
    url: 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8',
    tvgId: 'demo.bipbop',
    isHd: true,
  },
  {
    id: 'demo_blender_ireplay',
    sourceId: 'demo',
    name: 'Blender Open Movie Test (HLS)',
    number: 3,
    logo: '',
    group: 'Demo Public',
    url: 'https://ireplay.tv/test/blender.m3u8',
    tvgId: 'demo.blender',
    isHd: true,
  },
];
