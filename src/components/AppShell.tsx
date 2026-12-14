import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  Calendar,
  CreditCard,
  Film,
  Heart,
  Home,
  ListVideo,
  LogIn,
  LogOut,
  Menu,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Phone,
  Search,
  Settings,
  Shield,
  Snowflake,
  Sparkles,
  Star,
  Trophy,
  Tv,
  Users,
  X,
} from 'lucide-react';
import { SilTvLogo } from '@/components/SilTvLogo';
import { PushLiveToast, PushNotificationsDrawer } from '@/components/PushNotificationsPanel';
import { useAuth } from '@/contexts/AuthContext';
import { useAppConfig } from '@/contexts/AppConfigContext';
import { usePushNotifications } from '@/contexts/PushNotificationsContext';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { maskEmail } from '@/lib/hlsHelper';

const SIDEBAR_COLLAPSED_KEY = 'siltv_sidebar_collapsed_v1';

const AppShellContext = createContext<boolean>(false);

export function useIsInsideAppShell(): boolean {
  return useContext(AppShellContext);
}

interface NavItemDef {
  key: string;
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  visible: boolean;
}

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    firebaseUser,
    guestName,
    isAdmin,
    isApproved,
    accessMode,
    profiles,
    activeProfile,
    selectProfile,
    logout,
  } = useAuth();
  const {
    branding,
    features,
    headerConfig,
    donationsConfig,
    activeTheme,
    toggleQuickTheme,
  } = useAppConfig();
  const isOnline = useOnlineStatus();
  const { unreadCount, isSubscribed, markAllRead } = usePushNotifications();
  const location = useLocation();
  const navigate = useNavigate();
  // siltv-global-search-shortcut
  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable));
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === '/')) {
        e.preventDefault();
        navigate('/search');
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [navigate]);

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  // Close mobile overlays when navigating
  useEffect(() => {
    setMobileMenuOpen(false);
    setMobileSearchOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (mobileSearchOpen) {
      mobileSearchInputRef.current?.focus();
    }
  }, [mobileSearchOpen]);

  // Global keyboard shortcut "/" to jump to Search page
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        isApproved &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        e.preventDefault();
        navigate('/search');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isApproved, navigate]);

  const hiddenSet = new Set(branding.hiddenMenuItems || []);
  const labels = branding.menuLabels || {};

  // Primary navigation aligned with Tizen Smart TV structure
  const primaryNavItems: NavItemDef[] = [
    {
      key: 'home',
      to: '/',
      label: labels.home || 'Acasă',
      icon: Home,
      visible: !hiddenSet.has('home'),
    },
    {
      key: 'live',
      to: '/live',
      label: labels.live || 'Live TV',
      icon: Tv,
      visible: features.liveTv && !hiddenSet.has('live'),
    },
    {
      key: 'sport',
      to: '/sport',
      label: 'Sport',
      icon: Trophy,
      visible: features.liveTv && !hiddenSet.has('live'),
    },
    {
      key: 'movies',
      to: '/movies',
      label:
        !labels.movies ||
        /^filme(\s*(&|si|și)\s*desene)?$/i.test(String(labels.movies).trim())
          ? 'Filme Online'
          : labels.movies,
      icon: Film,
      visible: features.movies && !hiddenSet.has('movies'),
    },
    {
      key: 'cartoons',
      to: '/desene',
      label: labels.cartoons || 'Desene',
      icon: Sparkles,
      visible: features.movies && !hiddenSet.has('cartoons'),
    },
    {
      key: 'epg',
      to: '/epg',
      label: labels.epg === 'Ghid TV' || !labels.epg ? 'Ghid EPG' : labels.epg,
      icon: Calendar,
      visible: features.epg && !hiddenSet.has('epg'),
    },
    {
      key: 'addons',
      to: '/addons',
      label: labels.addons || 'Addon TV',
      icon: Package,
      visible: !hiddenSet.has('addons'),
    },
    {
      key: 'favorites',
      to: '/favorites',
      label: labels.favorites || 'Favorite',
      icon: Star,
      visible: !hiddenSet.has('favorites'),
    },
    {
      key: 'search',
      to: '/search',
      label: labels.search || 'Căutare',
      icon: Search,
      visible: !hiddenSet.has('search'),
    },
  ].filter((item) => item.visible);

  // Separate Contact button directly above Setări
  const utilityNavItems: NavItemDef[] = [
    {
      key: 'plans',
      to: '/plans',
      label: 'Abonament & Plată',
      icon: CreditCard,
      visible: true,
    },
    {
      key: 'sources',
      to: '/sources',
      label: 'Surse & Liste',
      icon: ListVideo,
      visible: isApproved,
    },
    {
      key: 'contact',
      to: '/contact',
      label: labels.contact || 'Contact',
      icon: Phone,
      visible: true,
    },
    {
      key: 'settings',
      to: '/settings',
      label: labels.settings || 'Setări',
      icon: Settings,
      visible: !hiddenSet.has('settings'),
    },
  ].filter((item) => item.visible);

  // Mobile bottom bar (one-handed primary destinations)
  const mobileBottomTabs = [
    { key: 'home', to: '/', label: 'Acasă', icon: Home, show: true },
    { key: 'live', to: '/live', label: 'Live TV', icon: Tv, show: features.liveTv },
    { key: 'movies', to: '/movies', label: 'Filme', icon: Film, show: features.movies },
    { key: 'cartoons', to: '/desene', label: 'Desene', icon: Sparkles, show: features.movies },
    { key: 'epg', to: '/epg', label: 'Ghid', icon: Calendar, show: features.epg },
    { key: 'favorites', to: '/favorites', label: 'Favorite', icon: Star, show: true },
  ].filter((item) => item.show);

  // Announcement banner check (disabled in top bar; handled via AnnouncementPopup)
  const banner = features.announcementBanner;
  const showInlineBanner = false;
  const now = Date.now();
  const bannerActive = Boolean(
    showInlineBanner &&
      banner?.enabled &&
      banner.text &&
      !bannerDismissed &&
      (!banner.startDate || Date.parse(banner.startDate) <= now) &&
      (!banner.endDate || Date.parse(banner.endDate) >= now)
  );

  const liveDonationSnippet =
    donationsConfig.text ||
    donationsConfig.message ||
    headerConfig.donationText ||
    branding.donationText ||
    '';

  const handleMobileSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    navigate(`/search?q=${encodeURIComponent(searchQuery.trim())}`);
    setMobileSearchOpen(false);
  };

  const isLiveRoute = location.pathname === '/live' || location.pathname === '/sport';
  const isWinter = activeTheme === 'winter';

  return (
    <AppShellContext.Provider value={true}>
      <div
        className={`w-full bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col md:flex-row ${
          isLiveRoute ? 'h-[100dvh] overflow-hidden' : 'min-h-[100dvh]'
        }`}
      >
        {/* DESKTOP COLLAPSIBLE SIDEBAR (>= md) */}
        <aside
          aria-label="Meniu lateral principal"
          className={`hidden md:flex flex-col shrink-0 sticky top-0 h-[100dvh] bg-[var(--bg-panel)] border-r border-white/10 transition-[width] duration-200 z-30 ${
            collapsed ? 'w-[76px]' : 'w-[252px]'
          }`}
        >
          {/* Brand + Collapse Toggle */}
          <div className="h-[64px] px-3.5 flex items-center justify-between gap-2 border-b border-white/10 shrink-0">
            <Link
              to="/"
              className="flex items-center min-w-0 min-h-[44px]"
              aria-label={branding.appName || 'SilTV'}
              title={branding.appName || 'SilTV'}
            >
              <SilTvLogo size={30} showName={!collapsed} />
            </Link>
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={collapsed ? 'Extinde meniul lateral' : 'Restrânge meniul lateral'}
              title={collapsed ? 'Extinde meniul' : 'Restrânge meniul'}
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/5 transition-colors shrink-0"
            >
              {collapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          </div>

          {/* Quick Global Search Trigger */}
          <div data-sidebar-quick-search="1" className="px-2.5 pt-2.5 pb-1 shrink-0">
            <Link
              to="/search"
              title="Caută canale, filme sau desene (Ctrl+K)"
              className={`w-full h-9 rounded-xl bg-[var(--bg-card)] border border-white/10 hover:border-[#38BDF8]/50 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center transition-colors ${
                collapsed ? 'justify-center px-0' : 'justify-between px-2.5 gap-2'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <Search className="w-3.5 h-3.5 shrink-0" />
                {!collapsed && <span className="truncate">Caută...</span>}
              </span>
              {!collapsed && (
                <kbd className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] font-mono text-[var(--text-secondary)] shrink-0">
                  Ctrl K
                </kbd>
              )}
            </Link>
          </div>

          {/* Primary Navigation Links */}
          <nav className="flex-1 overflow-y-auto px-2.5 py-2 space-y-0.5 no-scrollbar [mask-image:linear-gradient(to_bottom,black_90%,transparent_100%)]" aria-label="Navigare principală">
            {primaryNavItems.map((item) => {
              const Icon = item.icon;
              if (!isApproved && item.key !== 'contact') {
                return (
                  <div
                    key={item.key}
                    className={`flex items-center gap-3 px-3 min-h-[44px] rounded-xl text-sm text-[var(--text-secondary)] opacity-45 cursor-not-allowed ${
                      collapsed ? 'justify-center px-0' : ''
                    }`}
                    title={item.label}
                  >
                    <Icon className="w-[19px] h-[19px] shrink-0" />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </div>
                );
              }
              return (
                <NavLink
                  key={item.key}
                  to={item.to}
                  end={item.to === '/'}
                  title={collapsed ? item.label : undefined}
                  className={({ isActive }) =>
                    `relative flex items-center gap-3 px-3 min-h-[44px] rounded-xl text-sm font-medium transition-colors ${
                      collapsed ? 'justify-center px-0' : ''
                    } ${
                      isActive
                        ? 'bg-[#38BDF8]/14 text-[#38BDF8] font-semibold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.06]'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[#38BDF8]"
                        />
                      )}
                      <Icon className="w-[19px] h-[19px] shrink-0" />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </>
                  )}
                </NavLink>
              );
            })}

            <div className="my-2.5 border-t border-white/10" />

            {/* Utility Navigation: Surse, then Contact directly above Setări, then Admin */}
            {utilityNavItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.key}
                  to={item.to}
                  title={collapsed ? item.label : undefined}
                  className={({ isActive }) =>
                    `relative flex items-center gap-3 px-3 min-h-[44px] rounded-xl text-sm font-medium transition-colors ${
                      collapsed ? 'justify-center px-0' : ''
                    } ${
                      isActive
                        ? 'bg-[#38BDF8]/14 text-[#38BDF8] font-semibold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.06]'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[#38BDF8]"
                        />
                      )}
                      <Icon className="w-[19px] h-[19px] shrink-0" />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </>
                  )}
                </NavLink>
              );
            })}

            {isAdmin && (
              <NavLink
                to="/admin"
                title={collapsed ? 'Panou Admin' : undefined}
                className={({ isActive }) =>
                  `relative flex items-center gap-3 px-3 min-h-[44px] rounded-xl text-sm font-medium transition-colors ${
                    collapsed ? 'justify-center px-0' : ''
                  } ${
                    isActive
                      ? 'bg-[#38BDF8]/14 text-[#38BDF8] font-semibold'
                      : 'text-sky-300/90 hover:text-sky-200 hover:bg-white/[0.06]'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[#38BDF8]"
                      />
                    )}
                    <Shield className="w-[19px] h-[19px] shrink-0" />
                    {!collapsed && <span className="truncate">Admin</span>}
                  </>
                )}
              </NavLink>
            )}

            {/* Live Firestore Donation Hint when expanded */}
            {!collapsed && liveDonationSnippet && (
              <Link
                to="/contact"
                className="mt-3 block p-3 rounded-xl bg-[var(--bg-card)] border border-white/10 hover:border-[#38BDF8]/40 transition-colors"
              >
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#38BDF8] mb-1">
                  <Heart className="w-3.5 h-3.5 shrink-0" />
                  <span>Susținere & Contact</span>
                </div>
                <p className="text-[11px] text-[var(--text-secondary)] line-clamp-2 leading-relaxed">
                  {liveDonationSnippet}
                </p>
              </Link>
            )}
          </nav>

          {/* Sidebar Footer: Notifications, Quick Theme Toggle, Profile Selector, Account & Logout */}
          <div className="p-2.5 border-t border-white/10 space-y-2 shrink-0">
            <div data-compact-footer-actions="1" className={collapsed ? 'space-y-1.5' : 'grid grid-cols-2 gap-1.5'}>
<button
              type="button"
              onClick={() => {
                setNotificationsOpen(true);
                markAllRead();
              }}
              aria-label="Deschide notificările push"
              title={
                unreadCount > 0
                  ? `Notificări (${unreadCount} necitite)`
                  : isSubscribed
                    ? 'Notificări push active'
                    : 'Notificări push'
              }
              className={`relative w-full min-h-[36px] px-2 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                collapsed ? 'justify-center px-0' : 'justify-between'
              } ${
                unreadCount > 0
                  ? 'bg-[#38BDF8]/12 border-[#38BDF8]/40 text-[#38BDF8]'
                  : 'bg-[var(--bg-card)] border-white/10 text-[var(--text-primary)] hover:border-[#38BDF8]/50'
              }`}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <Bell className={`w-4 h-4 shrink-0 ${isSubscribed || unreadCount > 0 ? 'text-[#38BDF8]' : 'text-[var(--text-secondary)]'}`} />
                {!collapsed && <span className="truncate">Notificări</span>}
              </span>
              {unreadCount > 0 && (
                <span
                  className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-md bg-[#38BDF8] text-[#090C12] text-[10px] font-bold tabular-nums shrink-0 ${
                    collapsed ? 'absolute top-1 right-1' : ''
                  }`}
                >
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={toggleQuickTheme}
              aria-label={
                isWinter
                  ? 'Comută la tema principală Cinema Dark'
                  : 'Activează Winter Mode (fulgi de zăpadă)'
              }
              title={
                isWinter
                  ? 'Activ: Winter Mode — apasă pentru Cinema Dark'
                  : 'Activ: Cinema Dark — apasă pentru Winter Mode'
              }
              className={`w-full min-h-[36px] px-2 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                collapsed ? 'justify-center px-0' : ''
              } ${
                isWinter
                  ? 'bg-sky-500/15 border-sky-400/40 text-sky-300 hover:bg-sky-500/25'
                  : 'bg-[var(--bg-card)] border-white/10 text-[var(--text-primary)] hover:border-[#38BDF8]/50'
              }`}
            >
              {isWinter ? (
                <Snowflake className="w-4 h-4 shrink-0 text-sky-300" />
              ) : (
                <Moon className="w-4 h-4 shrink-0 text-[#38BDF8]" />
              )}
              {!collapsed && (
                <span className="truncate">
                  {isWinter ? 'Winter' : 'Temă'}
                </span>
              )}
            </button>
            </div>

            {!collapsed && isApproved && features.multiProfile && profiles.length > 1 && (
              <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[var(--bg-card)] border border-white/10">
                <Users className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
                <select
                  value={activeProfile?.id || 'default'}
                  onChange={(e) => selectProfile(e.target.value)}
                  aria-label="Selectează profilul"
                  className="flex-1 min-w-0 bg-transparent text-xs font-medium text-[var(--text-primary)] focus:outline-none"
                >
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id} className="bg-[#0D111A] text-[#F1F5F9]">
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {firebaseUser ? (
              <div
                className={`flex items-center gap-2 ${
                  collapsed ? 'justify-center' : 'justify-between px-1'
                }`}
              >
                {!collapsed && (
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-[11px] leading-none mb-0.5 font-medium ${
                        accessMode === 'suspended'
                          ? 'text-red-400'
                          : accessMode === 'registered_preview'
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                      }`}
                    >
                      {accessMode === 'admin'
                        ? 'Admin'
                        : accessMode === 'active'
                          ? 'Cont activ'
                          : accessMode === 'suspended'
                            ? 'Suspendat'
                            : 'Test 20s · Neactivat'}
                    </p>
                    <p className="text-xs font-medium text-[var(--text-primary)] truncate tabular-nums">
                      {maskEmail(firebaseUser.email)}
                    </p>
                  </div>
                )}
                <button
                  type="button"
                  onClick={logout}
                  aria-label="Ieșire din cont"
                  title="Ieșire"
                  className="min-w-[40px] min-h-[40px] px-2.5 rounded-xl bg-[var(--bg-card)] border border-white/10 text-[var(--text-secondary)] hover:text-red-300 hover:border-red-500/40 flex items-center justify-center gap-1.5 text-xs font-medium transition-colors shrink-0"
                >
                  <LogOut className="w-4 h-4" />
                  {!collapsed && <span className="sr-only">Ieșire</span>}
                </button>
              </div>
            ) : (
              <Link
                to="/auth/login"
                title="Autentificare / Înregistrare"
                className={`w-full min-h-[42px] px-3 rounded-xl bg-[#38BDF8] text-[#090C12] text-xs font-bold flex items-center gap-2 hover:brightness-110 transition ${
                  collapsed ? 'justify-center px-0' : 'justify-center'
                }`}
              >
                <LogIn className="w-4 h-4 shrink-0" />
                {!collapsed && <span className="truncate">Autentificare / Cont</span>}
              </Link>
            )}
          </div>
        </aside>

        {/* RIGHT MAIN WORKSPACE (Mobile Top Bar + Banners + Page Content + Mobile Bottom Bar) */}
        <div
          className={`flex-1 min-w-0 flex flex-col ${
            isLiveRoute ? 'h-[100dvh] overflow-hidden' : 'min-h-[100dvh]'
          }`}
        >
          {/* Global Announcement Banner */}
          {bannerActive && (
            <div
              className="px-4 py-1.5 text-xs font-medium text-white flex items-center justify-between gap-4 shrink-0"
              style={{ backgroundColor: banner.color || '#38BDF8' }}
            >
              <span className="truncate">{banner.text}</span>
              {banner.dismissible && (
                <button
                  type="button"
                  onClick={() => setBannerDismissed(true)}
                  aria-label="Închide anunțul"
                  className="min-w-[44px] min-h-[44px] -my-2 -mr-2 flex items-center justify-center rounded hover:bg-black/20 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          {/* Offline Notice */}
          {!isOnline && (
            <div className="px-4 py-1.5 text-xs font-medium bg-[#F5A524] text-[#090C12] text-center shrink-0">
              Mod offline — se folosesc datele salvate local în browser.
            </div>
          )}

          {/* MOBILE TOP BAR (< md) */}
          <header className="md:hidden h-[56px] sticky top-0 z-40 bg-[var(--bg-panel)]/95 backdrop-blur-md border-b border-white/10 px-3 flex items-center justify-between gap-2 shrink-0">
            <Link
              to="/"
              className="shrink-0 min-h-[44px] flex items-center"
              aria-label={branding.appName || 'SilTV'}
            >
              <SilTvLogo size={28} showName />
            </Link>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Push Notifications Button on Mobile */}
              <button
                type="button"
                onClick={() => {
                  setNotificationsOpen(true);
                  setMobileMenuOpen(false);
                  setMobileSearchOpen(false);
                  markAllRead();
                }}
                aria-label="Deschide notificările push"
                className={`relative min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border transition-colors ${
                  unreadCount > 0
                    ? 'bg-[#38BDF8]/15 border-[#38BDF8]/50 text-[#38BDF8]'
                    : 'bg-[var(--bg-card)] border-white/10 text-[var(--text-primary)]'
                }`}
              >
                <Bell className="w-5 h-5" />
                {unreadCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 min-w-[16px] h-[16px] px-1 rounded-md bg-[#38BDF8] text-[#090C12] text-[10px] font-bold tabular-nums flex items-center justify-center">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {/* Quick Theme Toggle on Mobile */}
              <button
                type="button"
                onClick={toggleQuickTheme}
                aria-label={
                  isWinter
                    ? 'Comută la tema principală Cinema Dark'
                    : 'Activează Winter Mode'
                }
                className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border transition-colors ${
                  isWinter
                    ? 'bg-sky-500/15 border-sky-400/40 text-sky-300'
                    : 'bg-[var(--bg-card)] border-white/10 text-[var(--text-primary)]'
                }`}
              >
                {isWinter ? <Snowflake className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
              </button>

              {isApproved && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileSearchOpen((v) => !v);
                    setMobileMenuOpen(false);
                  }}
                  aria-label={mobileSearchOpen ? 'Închide căutarea' : 'Caută canale, filme sau desene'}
                  aria-expanded={mobileSearchOpen}
                  className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border transition-colors ${
                    mobileSearchOpen
                      ? 'bg-[#38BDF8] border-[#38BDF8] text-[#090C12]'
                      : 'bg-[var(--bg-card)] border-white/10 text-[var(--text-primary)]'
                  }`}
                >
                  {mobileSearchOpen ? <X className="w-5 h-5" /> : <Search className="w-5 h-5" />}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen((v) => !v);
                  setMobileSearchOpen(false);
                }}
                aria-label={mobileMenuOpen ? 'Închide meniul' : 'Deschide meniul'}
                aria-expanded={mobileMenuOpen}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-[var(--bg-card)] border border-white/10 text-[var(--text-primary)]"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </header>

          {/* MOBILE EXPANDABLE SEARCH BAR */}
          {mobileSearchOpen && isApproved && (
            <div className="md:hidden sticky top-[56px] z-40 bg-[var(--bg-panel)] border-b border-white/10 px-3 py-2.5 shadow-xl shrink-0">
              <form onSubmit={handleMobileSearchSubmit} className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[var(--text-secondary)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={mobileSearchInputRef}
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Caută canale, filme sau desene..."
                    aria-label="Caută canale, filme sau desene"
                    className="w-full h-11 pl-10 pr-3 rounded-xl bg-[var(--bg-card)] border border-white/10 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none focus:border-[#38BDF8]"
                  />
                </div>
                <button
                  type="submit"
                  className="min-h-[44px] px-4 rounded-xl bg-[#38BDF8] text-[#090C12] text-xs font-semibold shrink-0"
                >
                  Caută
                </button>
              </form>
            </div>
          )}

          {/* PAGE CONTENT */}
          <div className={`flex-1 min-w-0 flex flex-col ${isLiveRoute ? 'min-h-0 overflow-hidden' : ''}`}>
            {children}
          </div>

          {/* SITE FOOTER WITH BIDIRECTIONAL ENTITY GRAPH (rel="me") */}
          {!isLiveRoute && (
            <footer className="border-t border-white/10 bg-[var(--bg-panel)]/60 px-4 sm:px-6 pt-4 pb-20 md:pb-5 text-xs text-[var(--text-secondary)]">
              <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-semibold text-[var(--text-primary)]">
                    {branding.appName || 'SilTV'}
                  </span>
                  <Link to="/about" className="hover:text-[#38BDF8] transition-colors">
                    Despre
                  </Link>
                  <Link to="/terms" className="hover:text-[#38BDF8] transition-colors">
                    Termeni
                  </Link>
                  <Link to="/privacy" className="hover:text-[#38BDF8] transition-colors">
                    Confidențialitate
                  </Link>
                  <a href="/llms.txt" className="hover:text-[#38BDF8] transition-colors">
                    llms.txt
                  </a>
                  <a href="/rss.xml" className="hover:text-[#38BDF8] transition-colors">
                    RSS
                  </a>
                  <a href="/sitemap.xml" className="hover:text-[#38BDF8] transition-colors">
                    Sitemap
                  </a>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <a
                    href="https://github.com/blgtsc1/siltv"
                    target="_blank"
                    rel="me noopener noreferrer"
                    className="hover:text-[#38BDF8] transition-colors"
                  >
                    GitHub
                  </a>
                  <a
                    href="https://huggingface.co/siltv"
                    target="_blank"
                    rel="me noopener noreferrer"
                    className="hover:text-[#38BDF8] transition-colors"
                  >
                    Hugging Face
                  </a>
                  <a
                    href="https://huggingface.co/spaces/siltv/siltv"
                    target="_blank"
                    rel="me noopener noreferrer"
                    className="hover:text-[#38BDF8] transition-colors"
                  >
                    HF Space
                  </a>
                  <a
                    href="https://deepwiki.com/blgtsc1/siltv"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-[#38BDF8] transition-colors"
                  >
                    DeepWiki
                  </a>
                </div>
              </div>
            </footer>
          )}
        </div>

        {/* MOBILE SLIDE-OUT DRAWER (< md) */}
        {mobileMenuOpen && (
          <div className="md:hidden fixed inset-x-0 top-[56px] bottom-[62px] z-[70] bg-[var(--bg-panel)]/98 backdrop-blur-lg border-t border-white/10 p-4 overflow-y-auto space-y-4">
            {(firebaseUser || guestName) && (
              <div className="px-3.5 py-3 rounded-xl bg-[var(--bg-card)] border border-white/10 flex items-center justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Conectat ca</span>
                <span className="font-medium truncate max-w-[190px] text-[var(--text-primary)]">
                  {firebaseUser ? maskEmail(firebaseUser.email) : guestName}
                </span>
              </div>
            )}

            {/* Quick Theme Switcher in Mobile Drawer */}
            <button
              type="button"
              onClick={toggleQuickTheme}
              className={`w-full min-h-[48px] px-4 rounded-xl border text-sm font-medium flex items-center justify-between transition-colors ${
                isWinter
                  ? 'bg-sky-500/15 border-sky-400/40 text-sky-200'
                  : 'bg-[var(--bg-card)] border-white/10 text-[var(--text-primary)]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                {isWinter ? (
                  <Snowflake className="w-5 h-5 text-sky-300" />
                ) : (
                  <Moon className="w-5 h-5 text-[#38BDF8]" />
                )}
                <span>{isWinter ? 'Winter Mode (Fulgi activi)' : 'Cinema Dark (Principală)'}</span>
              </span>
              <span className="text-xs px-2.5 py-1 rounded-lg bg-white/10">
                Schimbă
              </span>
            </button>

            <div className="flex flex-col gap-1">
              {primaryNavItems.map((item) => {
                const Icon = item.icon;
                if (!isApproved) {
                  return (
                    <div
                      key={item.key}
                      className="px-3.5 py-3 text-sm text-[var(--text-secondary)] opacity-50 flex items-center gap-3"
                    >
                      <Icon className="w-5 h-5" />
                      {item.label}
                    </div>
                  );
                }
                return (
                  <NavLink
                    key={item.key}
                    to={item.to}
                    end={item.to === '/'}
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      `px-3.5 py-3 rounded-xl text-sm font-medium min-h-[46px] flex items-center gap-3 ${
                        isActive
                          ? 'bg-[#38BDF8]/15 text-[#38BDF8] font-semibold'
                          : 'text-[var(--text-primary)] hover:bg-white/5'
                      }`
                    }
                  >
                    <Icon className="w-5 h-5 shrink-0" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}

              <div className="my-2 border-t border-white/10" />

              {/* Utility links: Surse, Contact directly above Setări */}
              {utilityNavItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.key}
                    to={item.to}
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      `px-3.5 py-3 rounded-xl text-sm font-medium min-h-[46px] flex items-center gap-3 ${
                        isActive
                          ? 'bg-[#38BDF8]/15 text-[#38BDF8] font-semibold'
                          : 'text-[var(--text-primary)] hover:bg-white/5'
                      }`
                    }
                  >
                    <Icon className="w-5 h-5 shrink-0" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}

              {isAdmin && (
                <NavLink
                  to="/admin"
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    `px-3.5 py-3 rounded-xl text-sm font-medium min-h-[46px] flex items-center gap-3 ${
                      isActive
                        ? 'bg-[#38BDF8]/15 text-[#38BDF8] font-semibold'
                        : 'text-sky-300 hover:bg-white/5'
                    }`
                  }
                >
                  <Shield className="w-5 h-5 shrink-0" />
                  <span>Panou Administrare</span>
                </NavLink>
              )}
            </div>

            <div className="pt-2 border-t border-white/10">
              {firebaseUser ? (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    logout();
                  }}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-sm font-medium flex items-center justify-center gap-2"
                >
                  <LogOut className="w-4 h-4" />
                  Ieșire din cont ({maskEmail(firebaseUser.email)})
                </button>
              ) : (
                <Link
                  to="/auth/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-[#38BDF8] text-[#090C12] text-sm font-bold flex items-center justify-center gap-2"
                >
                  <LogIn className="w-4 h-4" />
                  Autentificare / Înregistrare
                </Link>
              )}
            </div>
          </div>
        )}

        {/* MOBILE FIXED ONE-HANDED BOTTOM TAB BAR (< md) */}
        {isApproved && (
          <nav
            aria-label="Navigare mobilă"
            className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[var(--bg-panel)]/95 backdrop-blur-md border-t border-white/10 pb-safe"
          >
            <div
              className="grid h-[62px] items-center"
              style={{ gridTemplateColumns: `repeat(${mobileBottomTabs.length}, minmax(0, 1fr))` }}
            >
              {mobileBottomTabs.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.key}
                    to={item.to}
                    end={item.to === '/'}
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setMobileSearchOpen(false);
                    }}
                    className={({ isActive }) =>
                      `relative flex flex-col items-center justify-center gap-1 h-full min-h-[44px] transition-colors ${
                        isActive
                          ? 'text-[#38BDF8] font-semibold'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && (
                          <span
                            aria-hidden="true"
                            className="absolute top-0 inset-x-3 h-[2px] rounded-full bg-[#38BDF8]"
                          />
                        )}
                        <Icon className="w-5 h-5" />
                        <span className="text-[11px] leading-none tracking-tight whitespace-nowrap">
                          {item.label}
                        </span>
                      </>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </nav>
        )}
      </div>

      <PushNotificationsDrawer
        open={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
      />
      <PushLiveToast />
    </AppShellContext.Provider>
  );
};
