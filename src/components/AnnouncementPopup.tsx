import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { useAppConfig } from '@/contexts/AppConfigContext';

// Evidenta strict in memorie (fara localStorage si fara sessionStorage)
const dismissedAnnouncementKeys = new Set<string>();

function parseDateBound(raw: string | undefined, endOfDay: boolean): number | null {
  const val = (raw || '').trim();
  if (!val) return null;
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(val)
    ? `${val}${endOfDay ? 'T23:59:59' : 'T00:00:00'}`
    : val;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

export const AnnouncementPopup: React.FC = () => {
  const { features } = useAppConfig();
  const banner = features.announcementBanner;

  const announcementKey = useMemo(() => {
    const text = (banner?.text || '').trim();
    if (!text) return '';
    return `${text}|${banner?.startDate || ''}|${banner?.endDate || ''}`;
  }, [banner?.text, banner?.startDate, banner?.endDate]);

  const [dismissedKey, setDismissedKey] = useState<string>('');

  const isVisible = useMemo(() => {
    if (!banner?.enabled || !announcementKey) return false;
    if (dismissedKey === announcementKey || dismissedAnnouncementKeys.has(announcementKey)) {
      return false;
    }
    const now = Date.now();
    const startMs = parseDateBound(banner.startDate, false);
    const endMs = parseDateBound(banner.endDate, true);
    if (startMs !== null && now < startMs) return false;
    if (endMs !== null && now > endMs) return false;
    return true;
  }, [banner?.enabled, banner?.startDate, banner?.endDate, announcementKey, dismissedKey]);

  const handleClose = () => {
    if (announcementKey) {
      dismissedAnnouncementKeys.add(announcementKey);
      setDismissedKey(announcementKey);
    }
  };

  useEffect(() => {
    if (!isVisible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isVisible, announcementKey]);

  if (!isVisible) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="siltv-announcement-title"
      className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/70"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-md rounded-xl border p-5 space-y-4"
        style={{
          backgroundColor: 'var(--surface, var(--bg-panel))',
          borderColor: 'var(--border, var(--border-subtle))',
          color: 'var(--text, var(--text-primary))',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: banner?.color || 'var(--accent)' }}
            />
            <h2 id="siltv-announcement-title" className="text-base font-semibold">
              Anunț
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Închide anunțul"
            className="w-8 h-8 rounded-lg border flex items-center justify-center transition-colors"
            style={{
              backgroundColor: 'var(--surface2, var(--bg-card))',
              borderColor: 'var(--border, var(--border-subtle))',
              color: 'var(--text, var(--text-primary))',
            }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p
          className="text-sm leading-relaxed whitespace-pre-line"
          style={{ color: 'var(--muted, var(--text-secondary))' }}
        >
          {banner?.text}
        </p>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={handleClose}
            className="px-4 py-2 rounded-lg text-sm font-semibold transition-opacity hover:opacity-90"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-ink, #14110e)',
            }}
          >
            Am înțeles
          </button>
        </div>
      </div>
    </div>
  );
};
