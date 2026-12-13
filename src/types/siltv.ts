export type MediaType = 'live' | 'movie' | 'series';

export type AccountStatus = 'pending' | 'approved' | 'rejected' | 'blocked';
export type AccountRole = 'user' | 'moderator' | 'admin';

export interface UserAccount {
  uid: string;
  email: string;
  displayName?: string;
  status: AccountStatus;
  role: AccountRole;
  emailVerified: boolean;
  note?: string;
  expiresAt?: string;
  maxLists?: number;
  maxProfiles?: number;
  forceLogoutAt?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserProfile {
  id: string;
  uid: string;
  name: string;
  isKids: boolean;
  pinHash?: string;
  pinSalt?: string;
  blockedCategories?: string[];
  hideAdult: boolean;
  adultKeywords?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type SourceType = 'm3u_url' | 'm3u_text' | 'xtream' | 'manual' | 'demo';

export interface PlaylistSource {
  id: string;
  uid: string;
  name: string;
  type: SourceType;
  isEncrypted: boolean;
  encryptedPayload?: string;
  url?: string;
  xtreamServer?: string;
  xtreamUser?: string;
  xtreamPass?: string;
  refreshIntervalHours: number;
  lastRefreshedAt: number;
  liveCount: number;
  movieCount: number;
  seriesCount: number;
  accountInfo?: XtreamAccountInfo;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface XtreamAccountInfo {
  status?: string;
  expDate?: string;
  activeCons?: string;
  maxCons?: string;
  isTrial?: string;
}

export interface ChannelItem {
  id: string;
  sourceId: string;
  name: string;
  number: number;
  logo: string;
  group: string;
  url: string;
  tvgId?: string;
  tvgName?: string;
  catchup?: string;
  catchupDays?: number;
  catchupSource?: string;
  hasArchive?: boolean;
  streamId?: string;
  isHd?: boolean;
  isDefault?: boolean;
}

export interface ChannelHealthEntry {
  status: 'online' | 'offline';
  checkedAt: number;
  failCount: number;
  error?: string;
}

export interface MovieItem {
  id: string;
  sourceId: string;
  title: string;
  poster: string;
  group: string;
  url: string;
  year?: string;
  rating?: string;
  duration?: string;
  genre?: string;
  plot?: string;
  cast?: string;
  director?: string;
  trailerUrl?: string;
  subtitleUrl?: string;
  streamId?: string;
  containerExt?: string;
  addedAt?: number;
}

export interface EpisodeItem {
  id: string;
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  url: string;
  duration?: string;
  plot?: string;
  poster?: string;
  containerExt?: string;
}

export interface SeriesItem {
  id: string;
  sourceId: string;
  title: string;
  poster: string;
  group: string;
  year?: string;
  rating?: string;
  genre?: string;
  plot?: string;
  cast?: string;
  trailerUrl?: string;
  seriesId?: string;
  seasons?: Record<number, EpisodeItem[]>;
  addedAt?: number;
}

export interface EpgProgram {
  id: string;
  channelId: string;
  title: string;
  description?: string;
  start: number; // epoch ms
  stop: number;  // epoch ms
  category?: string;
}

export interface EpgChannelMeta {
  id: string;
  displayName: string;
  normalizedName: string;
  aliases?: string[];
  icon?: string;
}

export interface FavoriteItem {
  id: string;
  uid: string;
  profileId: string;
  mediaType: MediaType;
  itemId: string;
  title: string;
  logo: string;
  group: string;
  url: string;
  order: number;
  createdAt?: unknown;
}

export interface WatchProgressItem {
  id: string;
  uid: string;
  profileId: string;
  mediaType: MediaType;
  itemId: string;
  seriesId?: string;
  episodeId?: string;
  title: string;
  subtitle?: string;
  poster: string;
  url: string;
  position: number;
  duration: number;
  completed: boolean;
  seasonNumber?: number;
  episodeNumber?: number;
  updatedAt: number;
}

export type WatchlistStatus = 'plan_to_watch' | 'watching' | 'completed';

export interface WatchlistItem {
  id: string;
  uid: string;
  profileId: string;
  mediaType: 'movie' | 'series';
  itemId: string;
  title: string;
  poster: string;
  group: string;
  url?: string;
  year?: string;
  status: WatchlistStatus;
  position: number;
  duration: number;
  seasonNumber?: number;
  episodeNumber?: number;
  episodeId?: string;
  episodeTitle?: string;
  addedAt: number;
  updatedAt: number;
}

export interface UserPreferences {
  uid: string;
  theme: 'dark' | 'light' | 'auto';
  accentColor: string;
  uiScale: 'normal' | 'large';
  resumeLastChannel: boolean;
  lastChannelId?: string;
  proxyMode: 'auto' | 'always' | 'never';
  epgOffsetHours: number;
  hiddenCategories?: string[];
  categoryAliases?: Record<string, string>;
  categoryOrder?: string[];
  updatedAt: number;
}

export type ThemePreferenceMode = 'auto' | 'cinema' | 'on-air' | 'default' | 'winter';
export type ActiveTheme = 'cinema' | 'on-air' | 'default' | 'winter';

export interface BrandingConfig {
  section: 'branding';
  appName: string;
  slogan: string;
  logoDataUrl: string;
  logoUrl?: string;
  faviconDataUrl: string;
  authBackgroundUrl: string;
  accentColor: string;
  bgColor: string;
  panelColor: string;
  textColor: string;
  borderRadiusPx: number;
  fontSizeScale: number;
  defaultTheme: 'dark' | 'light' | 'auto';
  donationText?: string;
  headerPhone?: string;
  menuOrder: string[];
  hiddenMenuItems: string[];
  menuLabels: Record<string, string>;
  homeRows: {
    id: string;
    title: string;
    visible: boolean;
    itemsCount: number;
  }[];
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface ContactConfig {
  section?: 'contact';
  email?: string;
  phone?: string;
  whatsapp?: string;
  telegram?: string;
  facebookUrl?: string;
  facebookName?: string;
  facebookId?: string;
  welcomeMessage?: string;
  donationText?: string;
  supportHours?: string;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface DonationsConfig {
  section?: 'donations';
  enabled?: boolean;
  title?: string;
  text?: string;
  message?: string;
  iban?: string;
  revolut?: string;
  paypal?: string;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface HeaderConfig {
  section?: 'header';
  phone?: string;
  donationText?: string;
  announcement?: string;
  welcomeText?: string;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface ThemeConfig {
  section?: 'theme';
  mode?: string;
  activeTheme?: string;
  winterMode?: boolean;
  accentColor?: string;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface SeasonalConfig {
  section?: 'seasonal';
  winterMode?: boolean;
  enabled?: boolean;
  snowEnabled?: boolean;
  message?: string;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface TextsConfig {
  section: 'texts';
  activeLanguage: string;
  availableLanguages: string[];
  strings: Record<string, Record<string, string>>;
  welcomeMessage?: string;
  donationText?: string;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface AuthPublicConfig {
  section: 'authPublic';
  googleEnabled: boolean;
  emailPasswordEnabled: boolean;
  minPasswordLength: number;
  requireEmailVerification: boolean;
  turnstileEnabled: boolean;
  turnstileSiteKey: string;
  registrationEnabled: boolean;
  manualApprovalRequired: boolean;
  autoApproveVerified: boolean;
  allowedEmailDomains: string[];
  blockedEmailDomains: string[];
  disposableDomains: string[];
  blockedIps: string[];
  maxAccounts: number;
  maxLoginAttemptsPerHour: number;
  emailTemplates: {
    welcome: { subject: string; body: string };
    approved: { subject: string; body: string };
    rejected: { subject: string; body: string };
    reset: { subject: string; body: string };
  };
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface FeaturesConfig {
  section: 'features';
  liveTv: boolean;
  movies: boolean;
  series: boolean;
  epg: boolean;
  catchup: boolean;
  proxy: boolean;
  parentalControl: boolean;
  multiProfile: boolean;
  listSync: boolean;
  winterMode?: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  announcementBanner: {
    enabled: boolean;
    text: string;
    color: string;
    startDate: string;
    endDate: string;
    dismissible: boolean;
  };
  pendingCustomMessage: string;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface LimitsConfig {
  section: 'limits';
  maxListsPerUser: number;
  maxChannelsPerUser: number;
  minRefreshMinutes: number;
  proxyRequestsPerMinute: number;
  proxyMaxBytes: number;
  proxyAllowedDomains: string[];
  proxyBlockedDomains: string[];
  proxyTimeoutMs: number;
  proxyUserAgent: string;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface CmsPageData {
  slug: string;
  title: string;
  markdownContent: string;
  published: boolean;
  updatedBy?: string;
  updatedAt?: unknown;
}

export interface DefaultChannelData {
  id: string;
  name: string;
  number: number;
  logo: string;
  group: string;
  url: string;
  hasCatchup: boolean;
  epgId: string;
  enabled: boolean;
  order: number;
  updatedAt?: unknown;
}

export interface DefaultCategoryData {
  id: string;
  name: string;
  order: number;
  hidden: boolean;
  isAdult: boolean;
  updatedAt?: unknown;
}

export interface DefaultEpgSourceData {
  id: string;
  name: string;
  url: string;
  refreshHours: number;
  offsetHours: number;
  enabled: boolean;
  updatedAt?: unknown;
}

export interface DefaultMovieData {
  id: string;
  title: string;
  poster: string;
  group: string;
  url: string;
  year?: string;
  rating?: string;
  duration?: string;
  genre?: string;
  plot?: string;
  cast?: string;
  director?: string;
  trailerUrl?: string;
  subtitleUrl?: string;
  enabled: boolean;
  order: number;
  updatedAt?: unknown;
}

export interface DefaultSeriesEpisode {
  id: string;
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  url: string;
  duration?: string;
  poster?: string;
}

export interface DefaultSeriesData {
  id: string;
  title: string;
  poster: string;
  group: string;
  year?: string;
  rating?: string;
  genre?: string;
  plot?: string;
  cast?: string;
  trailerUrl?: string;
  episodes: DefaultSeriesEpisode[];
  enabled: boolean;
  order: number;
  updatedAt?: unknown;
}

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  target: string;
  oldValue?: string;
  newValue?: string;
  createdAt?: unknown;
}

export interface ClientErrorEntry {
  id: string;
  uid: string;
  category: 'playback' | 'network' | 'parser' | 'auth';
  message: string;
  context?: string;
  createdAt?: unknown;
}

export interface ConfigVersionEntry {
  id: string;
  section: string;
  changedBy: string;
  changedByEmail?: string;
  summary: string;
  data: Record<string, unknown>;
  createdAt?: unknown;
}

export type PaymentMethodType = 'stripe' | 'paypal' | 'revolut' | 'bank' | 'crypto' | 'custom';

export interface PaymentMethodItem {
  id: string;
  type: PaymentMethodType;
  name: string;
  description: string;
  paymentUrl?: string;
  accountDetails?: string;
  priceLabel?: string;
  enabled: boolean;
  order: number;
}

export interface SubscriptionPlanItem {
  id: string;
  name: string;
  price: string;
  amountCents?: number;
  durationDays: number;
  description?: string;
  stripeLink?: string;
  paypalLink?: string;
  highlighted?: boolean;
  enabled: boolean;
}

export interface PaymentsConfig {
  section: 'payments';
  previewSeconds: number;
  requireAccountForFull: boolean;
  requirePaymentForFull: boolean;
  currency: string;
  defaultPriceLabel: string;
  activationNote: string;
  methods: PaymentMethodItem[];
  plans: SubscriptionPlanItem[];
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface PaymentRequestItem {
  id: string;
  uid: string;
  email: string;
  displayName?: string;
  methodId: string;
  methodName: string;
  methodType: PaymentMethodType;
  planName?: string;
  amountLabel?: string;
  reference?: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AccessMode =
  | 'admin'
  | 'active'
  | 'registered_preview'
  | 'guest_preview'
  | 'suspended';

export type TvAddonType = 'wgt' | 'apk' | 'addon' | 'other';

export type TvAddonCategory =
  | 'Smart TV'
  | 'Android TV'
  | 'Addon Player'
  | 'EPG / Utilitare'
  | 'Altele';

export interface TvAddonItem {
  id: string;
  name: string;
  type: TvAddonType;
  category: TvAddonCategory;
  version: string;
  platform: string;
  description: string;
  installSteps?: string;
  changelog?: string;
  downloadUrl: string;
  fileName?: string;
  originalFileName?: string;
  fileSize?: number;
  sha256?: string;
  iconUrl?: string;
  featured: boolean;
  enabled: boolean;
  order: number;
  downloadCount?: number;
  lastDownloadedAt?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MediaReviewItem {
  id: string;
  mediaKey: string;
  mediaType: 'movie' | 'series';
  itemId: string;
  itemTitle: string;
  uid: string;
  authorName: string;
  rating: number;
  comment?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MediaRatingSummary {
  average: number;
  count: number;
  distribution: [number, number, number, number, number];
}

export type PushNotificationCategory = 'noutati' | 'filme' | 'seriale' | 'sport' | 'sistem';

export interface PushNotificationItem {
  id: string;
  title: string;
  body: string;
  category: PushNotificationCategory;
  url?: string;
  published: boolean;
  sentBy: string;
  sentByName?: string;
  deliveredCount?: number;
  createdAt?: unknown;
}
