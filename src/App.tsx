import { AnnouncementPopup } from '@/components/AnnouncementPopup';
import ChatWidget from "./components/ChatWidget";
import React, { useEffect } from 'react';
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
import { AuthPage } from '@/pages/AuthPage';
import { HomePage } from '@/pages/HomePage';
import { LiveTvPage } from '@/pages/LiveTvPage';
import { MoviesPage } from '@/pages/MoviesPage';
import { SeriesPage } from '@/pages/SeriesPage';
import { EpgPage } from '@/pages/EpgPage';
import { AddonsPage } from '@/pages/AddonsPage';
import { SourcesPage } from '@/pages/SourcesPage';
import { FavoritesHistoryPage } from '@/pages/FavoritesHistoryPage';
import { SearchPage } from '@/pages/SearchPage';
import { ContactPage } from '@/pages/ContactPage';
import { PlansPage } from '@/pages/PlansPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { CmsPage } from '@/pages/CmsPage';
import { AdminPanelPage } from '@/pages/AdminPanelPage';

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
        path="/series"
        element={
          <ShellRoute>
            <SeriesPage />
          </ShellRoute>
        }
      />
      <Route
        path="/series/:seriesId"
        element={
          <ShellRoute>
            <SeriesPage />
          </ShellRoute>
        }
      />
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
                  <ChatWidget />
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
