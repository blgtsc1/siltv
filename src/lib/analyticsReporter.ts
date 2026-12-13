const VISITOR_STORAGE_KEY = 'siltv_visitor_id';
let memoryVisitorId: string | null = null;

export function getOrCreateVisitorId(): string {
  try {
    const existing = window.localStorage.getItem(VISITOR_STORAGE_KEY);
    if (existing) {
      memoryVisitorId = existing;
      return existing;
    }
    const created =
      memoryVisitorId || `vis_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    memoryVisitorId = created;
    window.localStorage.setItem(VISITOR_STORAGE_KEY, created);
    return created;
  } catch {
    if (!memoryVisitorId) {
      memoryVisitorId = `vis_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    }
    return memoryVisitorId;
  }
}

export interface WatchingPayload {
  title: string;
  mediaType: 'live' | 'movie' | 'series';
  channelId?: string;
  group?: string;
  playing: boolean;
}

export async function reportAnalyticsEvent(opts: {
  path: string;
  guestName?: string | null;
  token?: string | null;
  isHeartbeat?: boolean;
  watching?: WatchingPayload | null;
  keepalive?: boolean;
}): Promise<void> {
  try {
    await fetch('/api/analytics/visit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      },
      body: JSON.stringify({
        path: opts.path || window.location.pathname || '/',
        visitorId: getOrCreateVisitorId(),
        guestName: opts.guestName || '',
        referrer: document.referrer || '',
        screen: `${window.screen?.width || 0}x${window.screen?.height || 0}`,
        isHeartbeat: Boolean(opts.isHeartbeat),
        watching: opts.watching !== undefined ? opts.watching : undefined,
      }),
      keepalive: opts.keepalive ?? !opts.isHeartbeat,
    });
  } catch {
    // Non-blocking analytics
  }
}
