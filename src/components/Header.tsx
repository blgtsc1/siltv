import React from 'react';
import { Link } from 'react-router-dom';
import { LogOut, Moon, Phone, Snowflake } from 'lucide-react';
import { SilTvLogo } from '@/components/SilTvLogo';
import { useIsInsideAppShell } from '@/components/AppShell';
import { useAuth } from '@/contexts/AuthContext';
import { useAppConfig } from '@/contexts/AppConfigContext';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';

/**
 * Header renders null when a page is mounted inside AppShell (the primary desktop sidebar + mobile bar layout),
 * and provides a compact standalone Cinema Dark header for unauthenticated/standalone pages (e.g. PendingApprovalPage).
 */
export const Header: React.FC = () => {
  const insideShell = useIsInsideAppShell();
  const { firebaseUser, guestName, logout } = useAuth();
  const { branding, activeTheme, toggleQuickTheme } = useAppConfig();
  const isOnline = useOnlineStatus();

  if (insideShell) {
    return null;
  }

  const isWinter = activeTheme === 'winter';

  return (
    <>
      {!isOnline && (
        <div className="px-4 py-1.5 text-xs font-medium bg-[#F5A524] text-[#090C12] text-center">
          Mod offline — se folosesc datele salvate local în browser.
        </div>
      )}
      <header className="h-[58px] sticky top-0 z-40 bg-[var(--bg-panel)]/95 backdrop-blur-md border-b border-white/10 px-4 lg:px-6 flex items-center justify-between gap-3">
        <Link to="/" className="shrink-0 min-h-[44px] flex items-center" aria-label={branding.appName || 'SilTV'}>
          <SilTvLogo size={28} showName />
        </Link>

        <div className="flex items-center gap-2">
          <Link
            to="/contact"
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl bg-[var(--bg-card)] border border-white/10 text-xs font-medium text-[var(--text-primary)] hover:border-[#38BDF8]/50 transition-colors"
          >
            <Phone className="w-4 h-4 text-[#38BDF8]" />
            <span>Contact</span>
          </Link>

          <button
            type="button"
            onClick={toggleQuickTheme}
            aria-label={isWinter ? 'Comută la Cinema Dark' : 'Activează Winter Mode'}
            className={`min-w-[40px] min-h-[40px] px-2.5 flex items-center justify-center rounded-xl border transition-colors ${
              isWinter
                ? 'bg-sky-500/15 border-sky-400/40 text-sky-300'
                : 'bg-[var(--bg-card)] border-white/10 text-[var(--text-primary)]'
            }`}
          >
            {isWinter ? <Snowflake className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {(firebaseUser || guestName) && (
            <button
              type="button"
              onClick={logout}
              aria-label="Ieșire"
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl bg-[var(--bg-card)] border border-white/10 text-xs font-medium text-[var(--text-primary)] hover:border-red-500/50 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Ieșire</span>
            </button>
          )}
        </div>
      </header>
    </>
  );
};
