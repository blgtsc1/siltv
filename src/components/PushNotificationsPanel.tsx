import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  BellOff,
  BellRing,
  CheckCheck,
  ChevronRight,
  Clapperboard,
  Film,
  Megaphone,
  Send,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { usePushNotifications } from '@/contexts/PushNotificationsContext';
import type { PushNotificationCategory, PushNotificationItem } from '@/types/siltv';

const CATEGORY_META: Record<
  PushNotificationCategory,
  { label: string; colorClass: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  noutati: { label: 'Noutăți', colorClass: 'text-[#38BDF8]', Icon: Sparkles },
  filme: { label: 'Filme', colorClass: 'text-amber-300', Icon: Film },
  seriale: { label: 'Seriale', colorClass: 'text-violet-300', Icon: Clapperboard },
  sport: { label: 'Sport', colorClass: 'text-emerald-400', Icon: Trophy },
  sistem: { label: 'Sistem', colorClass: 'text-slate-300', Icon: Megaphone },
};

function formatNotifTime(val: unknown): string {
  if (!val) return 'Acum';
  let ms = 0;
  if (typeof val === 'number') ms = val;
  else if (typeof val === 'string') ms = Date.parse(val);
  else if (typeof val === 'object' && val !== null && 'toMillis' in val) {
    const fn = (val as { toMillis?: () => number }).toMillis;
    if (typeof fn === 'function') ms = fn.call(val);
  } else if (typeof val === 'object' && val !== null && 'seconds' in val) {
    ms = Number((val as { seconds?: number })?.seconds || 0) * 1000;
  }
  if (!ms || Number.isNaN(ms)) return 'Recent';

  const diffMin = Math.floor((Date.now() - ms) / 60_000);
  if (diffMin < 1) return 'Acum';
  if (diffMin < 60) return `Acum ${diffMin} min`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `Acum ${diffHr} h`;
  return new Date(ms).toLocaleDateString('ro-RO', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getSafeRelativePath(url?: string): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return null;
  return trimmed;
}

interface PushNotificationsDrawerProps {
  open: boolean;
  onClose: () => void;
}

export const PushNotificationsDrawer: React.FC<PushNotificationsDrawerProps> = ({
  open,
  onClose,
}) => {
  const navigate = useNavigate();
  const {
    notifications,
    unreadCount,
    markAllRead,
    permission,
    isSubscribed,
    isBusy,
    statusMessage,
    enablePush,
    disablePush,
    sendLocalTestNotification,
  } = usePushNotifications();

  if (!open) return null;

  const handleOpenNotification = (item: PushNotificationItem) => {
    markAllRead();
    const target = getSafeRelativePath(item.url);
    onClose();
    if (target) {
      navigate(target);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex justify-end bg-black/70 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Centru notificări push SilTV"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md h-full bg-[var(--bg-panel)] border-l border-white/10 flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#38BDF8]/12 border border-[#38BDF8]/25 flex items-center justify-center shrink-0">
              <BellRing className="w-4 h-4 text-[#38BDF8]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold leading-tight truncate">Notificări Push</h2>
              <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                {unreadCount > 0 ? `${unreadCount} necitite` : 'Toate citite'} ·{' '}
                {notifications.length} anunțuri
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Închide notificările"
            className="w-9 h-9 rounded-xl bg-[var(--bg-card)] border border-white/10 flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Subscription Control Panel */}
        <div className="p-4 border-b border-white/10 bg-[var(--bg-card)]/60 space-y-3 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Alerte dispozitiv{' '}
                <span className={isSubscribed ? 'text-emerald-400' : 'text-[var(--text-secondary)]'}>
                  · {isSubscribed ? 'Active' : permission === 'denied' ? 'Blocate în browser' : 'Inactive'}
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                Primești alerte instant pentru filme noi, seriale, meciuri Digi Sport și anunțuri importante.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isSubscribed ? (
              <button
                type="button"
                disabled={isBusy}
                onClick={disablePush}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[var(--bg-panel)] border border-white/15 hover:border-red-400/50 text-xs font-medium text-[var(--text-primary)] hover:text-red-300 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <BellOff className="w-3.5 h-3.5" />
                {isBusy ? 'Se procesează...' : 'Dezactivează push'}
              </button>
            ) : (
              <button
                type="button"
                disabled={isBusy}
                onClick={enablePush}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#38BDF8] hover:brightness-110 text-[#090C12] text-xs font-semibold transition whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Bell className="w-3.5 h-3.5" />
                {isBusy ? 'Se activează...' : 'Activează notificările push'}
              </button>
            )}

            <button
              type="button"
              onClick={sendLocalTestNotification}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[var(--bg-panel)] border border-white/10 hover:border-[#38BDF8]/50 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5 text-[#38BDF8]" />
              Testează
            </button>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[var(--bg-panel)] border border-white/10 hover:border-emerald-400/50 text-xs font-medium text-emerald-400 transition-colors whitespace-nowrap shrink-0 ml-auto"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Citite
              </button>
            )}
          </div>

          {statusMessage && (
            <p className="text-[11px] text-[#38BDF8] leading-relaxed">{statusMessage}</p>
          )}
        </div>

        {/* Notifications Feed */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {notifications.length === 0 ? (
            <div className="py-12 px-4 text-center space-y-2">
              <Bell className="w-8 h-8 text-[var(--text-secondary)] mx-auto opacity-60" />
              <p className="text-sm font-medium text-[var(--text-primary)]">
                Nicio notificare încă
              </p>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                Când echipa SilTV publică un film nou, un meci important sau o actualizare, va apărea instant aici.
              </p>
            </div>
          ) : (
            notifications.map((item) => {
              const meta = CATEGORY_META[item.category] || CATEGORY_META.noutati;
              const Icon = meta.Icon;
              const hasLink = Boolean(getSafeRelativePath(item.url));
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleOpenNotification(item)}
                  className="w-full text-left p-3.5 rounded-xl bg-[var(--bg-card)] border border-white/10 hover:border-[#38BDF8]/45 transition-colors space-y-1.5 group"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className={`inline-flex items-center gap-1 font-medium ${meta.colorClass}`}>
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      {meta.label}
                    </span>
                    <span className="text-[var(--text-secondary)] tabular-nums shrink-0">
                      {formatNotifTime(item.createdAt)}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <h3 className="text-sm font-semibold text-[var(--text-primary)] leading-snug">
                        {item.title}
                      </h3>
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        {item.body}
                      </p>
                    </div>
                    {hasLink && (
                      <ChevronRight className="w-4 h-4 text-[var(--text-secondary)] group-hover:text-[#38BDF8] shrink-0 mt-0.5 transition-colors" />
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

export const PushLiveToast: React.FC = () => {
  const navigate = useNavigate();
  const { liveToast, dismissLiveToast, markAllRead } = usePushNotifications();

  if (!liveToast) return null;

  const meta = CATEGORY_META[liveToast.category] || CATEGORY_META.noutati;
  const Icon = meta.Icon;
  const safePath = getSafeRelativePath(liveToast.url);

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 md:bottom-6 right-4 left-4 md:left-auto md:w-[380px] z-[95] rounded-2xl bg-[var(--bg-panel)] border border-[#38BDF8]/45 shadow-2xl p-4 space-y-2.5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#38BDF8]/15 border border-[#38BDF8]/30 flex items-center justify-center shrink-0 mt-0.5">
            <Icon className={`w-4 h-4 ${meta.colorClass}`} />
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="text-[11px] font-medium text-[#38BDF8]">
              Notificare Push · {meta.label}
            </div>
            <p className="text-sm font-semibold text-[var(--text-primary)] leading-snug">
              {liveToast.title}
            </p>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-3">
              {liveToast.body}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={dismissLiveToast}
          aria-label="Închide notificarea"
          className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/5 shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {safePath && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => {
              markAllRead();
              dismissLiveToast();
              navigate(safePath);
            }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#38BDF8] text-[#090C12] text-xs font-semibold hover:brightness-110 transition whitespace-nowrap"
          >
            Deschide
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
