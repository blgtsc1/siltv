import { AnnouncementPopup } from '@/components/AnnouncementPopup';
import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { AppShell } from '@/components/AppShell';
import { SeoManager } from '@/components/SeoManager';
import { WinterSnowLayer } from '@/components/WinterSnowLayer';
import { AppConfigProvider, useAppConfig } from '@/contexts/AppConfigContext';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { MediaProvider } from '@/contexts/MediaContext';
import { RatingsProvider } from '@/contexts/RatingsContext';
import { PushNotificationsProvider } from '@/contexts/PushNotificationsContext';
import { reportAnalyticsEvent } from '@/lib/analyticsReporter';

const ChatWidget = lazy(() => import('./components/ChatWidget'));
const AuthPage = lazy(() => import('@/pages/AuthPage').then((m) => ({ default: m.AuthPage })));
const HomePage = lazy(() => import('@/pages/HomePage').then((m) => ({ default: m.HomePage })));
const LiveTvPage = lazy(() => import('@/pages/LiveTvPage').then((m) => ({ default: m.LiveTvPage })));
const MoviesPage = lazy(() => import('@/pages/MoviesPage').then((m) => ({ default: m.MoviesPage })));
const CartoonsPage = lazy(() => import('@/pages/CartoonsPage').then((m) => ({ default: m.CartoonsPage })));
const EpgPage = lazy(() => import('@/pages/EpgPage').then((m) => ({ default: m.EpgPage })));
const AddonsPage = lazy(() => import('@/pages/AddonsPage').then((m) => ({ default: m.AddonsPage })));
const SourcesPage = lazy(() => import('@/pages/SourcesPage').then((m) => ({ default: m.SourcesPage })));
const FavoritesHistoryPage = lazy(() =>
  import('@/pages/FavoritesHistoryPage').then((m) => ({ default: m.FavoritesHistoryPage }))
);
const SearchPage = lazy(() => import('@/pages/SearchPage').then((m) => ({ default: m.SearchPage })));
const ContactPage = lazy(() => import('@/pages/ContactPage').then((m) => ({ default: m.ContactPage })));
const PlansPage = lazy(() => import('@/pages/PlansPage').then((m) => ({ default: m.PlansPage })));
const SettingsPage = lazy(() => import('@/pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const CmsPage = lazy(() => import('@/pages/CmsPage').then((m) => ({ default: m.CmsPage })));
const AdminPanelPage = lazy(() =>
  import('@/pages/AdminPanelPage').then((m) => ({ default: m.AdminPanelPage }))
);

const RouteFallback: React.FC = () => (
  <div className="flex-1 min-h-[60vh] bg-[var(--bg-app)] text-[var(--text-secondary)] flex items-center justify-center text-sm">
    Se încarcă...
  </div>
);

let lastTrackedVisit: { key: string; at: number } = { key: '', at: 0 };

const VisitTracker: React.FC = () => {
  const location = useLocation();
  const { firebaseUser, guestName, loading, getIdToken } = useAuth();
  const uid = firebaseUser?.uid || '';

  useEffect(() => {
    if (loading) return;
    const dedupKey = `${uid || guestName || 'anon'}:${location.pathname}`;
    const now = Date.now();
    if (lastTrackedVisit.key === dedupKey && now - lastTrackedVisit.at < 1000) {
      return;
    }
    lastTrackedVisit = { key: dedupKey, at: now };

    let cancelled = false;
    const sendTrack = async (isHeartbeat: boolean) => {
      const token = uid ? await getIdToken() : null;
      if (cancelled) return;
      await reportAnalyticsEvent({
        path: location.pathname,
        guestName,
        token,
        isHeartbeat,
      });
    };

    sendTrack(false);

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        sendTrack(true);
      }
    }, 20_000);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [location.pathname, uid, guestName, loading, getIdToken]);

  return null;
};

const ShellRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return <AppShell>{children}</AppShell>;
};

const RequireAdmin: React.FC<{ isAllowed: boolean; children: React.ReactNode }> = ({
  isAllowed,
  children,
}) => {
  if (!isAllowed) return <Navigate to="/" replace />;
  return <AppShell>{children}</AppShell>;
};

const AppRoutes: React.FC = () => {
  const { firebaseUser, isApproved, isAdmin, loading } = useAuth();
  const { features } = useAppConfig();

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex items-center justify-center text-sm">
        Se încarcă SilTV...
      </div>
    );
  }

  // Maintenance mode gate (Admin can still enter)
  if (features.maintenanceMode && !isAdmin && isApproved) {
    return (
      <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[var(--bg-panel)] border border-white/10 rounded-2xl p-8 text-center space-y-3">
          <h1 className="text-xl font-semibold">Mentenanță programată</h1>
          <p className="text-sm text-[var(--text-secondary)]">{features.maintenanceMessage}</p>
        </div>
      </div>
    );
  }

  const isAdminAllowed = Boolean(firebaseUser && isAdmin);

  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
      <Route path="/auth/login" element={<AuthPage />} />
      <Route path="/auth/register" element={<AuthPage />} />
      <Route path="/auth/forgot-password" element={<AuthPage />} />
      <Route path="/terms" element={<CmsPage fixedSlug="terms" />} />
      <Route path="/privacy" element={<CmsPage fixedSlug="privacy" />} />
      <Route path="/about" element={<CmsPage fixedSlug="about" />} />
      <Route
        path="/contact"
        element={
          <ShellRoute>
            <ContactPage />
          </ShellRoute>
        }
      />
      <Route
        path="/plans"
        element={
          <ShellRoute>
            <PlansPage />
          </ShellRoute>
        }
      />
      <Route path="/page/:slug" element={<CmsPage />} />

      <Route
        path="/"
        element={
          <ShellRoute>
            <HomePage />
          </ShellRoute>
        }
      />
      <Route
        path="/live"
        element={
          <ShellRoute>
            <LiveTvPage />
          </ShellRoute>
        }
      />
      <Route
        path="/sport"
        element={
          <ShellRoute>
            <LiveTvPage initialGenre="Sport" />
          </ShellRoute>
        }
      />
      <Route
        path="/movies"
        element={
          <ShellRoute>
            <MoviesPage />
          </ShellRoute>
        }
      />
      <Route
        path="/movies/:movieId"
        element={
          <ShellRoute>
            <MoviesPage />
          </ShellRoute>
        }
      />
      <Route
        path="/desene"
        element={
          <ShellRoute>
            <CartoonsPage />
          </ShellRoute>
        }
      />
      <Route path="/series" element={<Navigate to="/movies" replace />} />
      <Route path="/series/:seriesId" element={<Navigate to="/movies" replace />} />
      <Route
        path="/epg"
        element={
          <ShellRoute>
            <EpgPage />
          </ShellRoute>
        }
      />
      <Route
        path="/addons"
        element={
          <ShellRoute>
            <AddonsPage />
          </ShellRoute>
        }
      />
      <Route
        path="/sources"
        element={
          <ShellRoute>
            <SourcesPage />
          </ShellRoute>
        }
      />
      <Route
        path="/favorites"
        element={
          <ShellRoute>
            <FavoritesHistoryPage />
          </ShellRoute>
        }
      />
      <Route
        path="/search"
        element={
          <ShellRoute>
            <SearchPage />
          </ShellRoute>
        }
      />
      <Route
        path="/settings"
        element={
          <ShellRoute>
            <SettingsPage />
          </ShellRoute>
        }
      />
      <Route
        path="/admin"
        element={
          <RequireAdmin isAllowed={isAdminAllowed}>
            <AdminPanelPage />
          </RequireAdmin>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
};

export function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AppConfigProvider>
          <AuthProvider>
            <MediaProvider>
              <RatingsProvider>
                <PushNotificationsProvider>
                  <WinterSnowLayer />
          <AnnouncementPopup />
                  <SeoManager />
                  <VisitTracker />
                  <AppRoutes />
                  <Suspense fallback={null}>
                    <ChatWidget />
                  </Suspense>
                </PushNotificationsProvider>
              </RatingsProvider>
            </MediaProvider>
          </AuthProvider>
        </AppConfigProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}

export default App;
