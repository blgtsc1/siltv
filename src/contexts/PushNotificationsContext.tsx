import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import {
  fetchNotificationsOnly,
  fetchPublicBootstrap,
  getCachedPublicBootstrap,
  subscribePublicBootstrap,
} from '@/lib/publicBootstrap';
import type { PushNotificationItem } from '@/types/siltv';

const PUSH_LAST_SEEN_KEY = 'siltv_push_last_seen_v1';
const PUSH_OPT_IN_KEY = 'siltv_push_opt_in_v1';

export type BrowserPushPermission = 'default' | 'granted' | 'denied' | 'unsupported';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function getNotifTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof val === 'object' && val !== null && 'toMillis' in val) {
    const fn = (val as { toMillis?: () => number }).toMillis;
    if (typeof fn === 'function') return fn.call(val);
  }
  if (typeof val === 'object' && val !== null && 'seconds' in val) {
    return Number((val as { seconds?: number })?.seconds || 0) * 1000;
  }
  return 0;
}

function getInitialPermission(): BrowserPushPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission as BrowserPushPermission;
}

interface PushNotificationsContextValue {
  notifications: PushNotificationItem[];
  unreadCount: number;
  liveToast: PushNotificationItem | null;
  dismissLiveToast: () => void;
  markAllRead: () => void;
  permission: BrowserPushPermission;
  isSubscribed: boolean;
  isBusy: boolean;
  statusMessage: string | null;
  enablePush: () => Promise<boolean>;
  disablePush: () => Promise<void>;
  sendLocalTestNotification: () => Promise<void>;
}

const PushNotificationsContext = createContext<PushNotificationsContextValue | undefined>(undefined);

export const PushNotificationsProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { firebaseUser, getIdToken } = useAuth();
  const [notifications, setNotifications] = useState<PushNotificationItem[]>([]);
  const [lastSeenAt, setLastSeenAt] = useState<number>(() => {
    try {
      return Number(localStorage.getItem(PUSH_LAST_SEEN_KEY) || 0) || 0;
    } catch {
      return 0;
    }
  });
  const [liveToast, setLiveToast] = useState<PushNotificationItem | null>(null);
  const [permission, setPermission] = useState<BrowserPushPermission>(() => getInitialPermission());
  const [isSubscribed, setIsSubscribed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(PUSH_OPT_IN_KEY) === '1' && getInitialPermission() === 'granted';
    } catch {
      return false;
    }
  });
  const [isBusy, setIsBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const hydratedRef = useRef(false);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const toastTimerRef = useRef<number | null>(null);

  const showNativeBrowserAlert = useCallback(async (title: string, body: string, url?: string) => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;

    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration('/sw.js');
        if (reg && typeof reg.showNotification === 'function') {
          await reg.showNotification(title, {
            body,
            icon: '/pwa-192x192.png',
            badge: '/pwa-192x192.png',
            data: { url: url || '/' },
          });
          return;
        }
      }
      const n = new Notification(title, {
        body,
        icon: '/pwa-192x192.png',
      });
      n.onclick = () => {
        window.focus();
        if (url && url.startsWith('/')) {
          window.location.assign(url);
        }
      };
    } catch {
      // Browser environment (e.g. sandboxed iframe) may block native notification constructor
    }
  }, []);

  // Check existing Service Worker PushManager subscription on mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    setPermission(getInitialPermission());
    if (!('serviceWorker' in navigator)) return;

    navigator.serviceWorker
      .getRegistration('/sw.js')
      .then(async (reg) => {
        if (!reg || !reg.pushManager) return;
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          setIsSubscribed(true);
        }
      })
      .catch(() => {
        // Ignore SW lookup failures in restricted preview frames
      });
  }, []);

  // Load published pushNotifications from server-side bootstrap cache (0 Firestore reads per visitor)
  useEffect(() => {
    let active = true;

    const applyNotifications = (rawList: PushNotificationItem[] | undefined) => {
      if (!active || !Array.isArray(rawList)) return;
      const list = rawList
        .filter((data) => data && data.id && data.title)
        .sort(
          (a, b) => getNotifTimestampMs(b.createdAt) - getNotifTimestampMs(a.createdAt)
        );

      if (!hydratedRef.current) {
        hydratedRef.current = true;
        list.forEach((n) => seenIdsRef.current.add(n.id));
      } else {
        const newlyArrived = list.find((n) => !seenIdsRef.current.has(n.id));
        list.forEach((n) => seenIdsRef.current.add(n.id));
        if (newlyArrived) {
          setLiveToast(newlyArrived);
          if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
          toastTimerRef.current = window.setTimeout(() => setLiveToast(null), 9000);
          if (isSubscribed || permission === 'granted') {
            showNativeBrowserAlert(newlyArrived.title, newlyArrived.body, newlyArrived.url);
          }
        }
      }

      setNotifications(list.slice(0, 40));
    };

    const cached = getCachedPublicBootstrap();
    if (cached?.hydrated && Array.isArray(cached.data.pushNotifications)) {
      applyNotifications(cached.data.pushNotifications);
    }

    const unsub = subscribePublicBootstrap((envelope) => {
      if (envelope.hydrated && Array.isArray(envelope.data.pushNotifications)) {
        applyNotifications(envelope.data.pushNotifications);
      }
    });

    fetchPublicBootstrap()
      .then((envelope) => {
        if (envelope.hydrated && Array.isArray(envelope.data.pushNotifications)) {
          applyNotifications(envelope.data.pushNotifications);
        }
      })
      .catch(() => {});

    // Visibility-aware 5-minute lightweight poll (reads server RAM = 0 Firestore reads)
    const pollInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchNotificationsOnly().catch(() => {});
      }
    }, 5 * 60 * 1000);

    return () => {
      active = false;
      unsub();
      window.clearInterval(pollInterval);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, [isSubscribed, permission, showNativeBrowserAlert]);

  const unreadCount = useMemo(() => {
    if (notifications.length === 0) return 0;
    return notifications.filter((n) => getNotifTimestampMs(n.createdAt) > lastSeenAt).length;
  }, [notifications, lastSeenAt]);

  const markAllRead = useCallback(() => {
    const now = Date.now();
    setLastSeenAt(now);
    try {
      localStorage.setItem(PUSH_LAST_SEEN_KEY, String(now));
    } catch {
      // Ignore storage error
    }
  }, []);

  const dismissLiveToast = useCallback(() => {
    setLiveToast(null);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
  }, []);

  const enablePush = useCallback(async (): Promise<boolean> => {
    setIsBusy(true);
    setStatusMessage(null);
    try {
      if (typeof window === 'undefined' || !('Notification' in window)) {
        setPermission('unsupported');
        setStatusMessage('Browserul curent nu suportă notificări push native, dar vei primi alertele live în aplicație.');
        return false;
      }

      const perm = await Notification.requestPermission();
      setPermission(perm as BrowserPushPermission);

      if (perm !== 'granted') {
        setIsSubscribed(false);
        setStatusMessage(
          perm === 'denied'
            ? 'Notificările sunt blocate în setările browserului. Permite notificările pentru acest site și încearcă din nou.'
            : 'Permisiunea pentru notificări nu a fost acceptată.'
        );
        return false;
      }

      // Register Service Worker + Web Push subscription with server VAPID key
      let webPushRegistered = false;
      if ('serviceWorker' in navigator && 'PushManager' in window) {
        try {
          const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
          await navigator.serviceWorker.ready;

          const keyResp = await fetch('/api/push/vapid-public-key');
          if (keyResp.ok) {
            const keyData = await keyResp.json();
            if (keyData?.publicKey) {
              let sub = await reg.pushManager.getSubscription();
              if (!sub) {
                const appServerKey = urlBase64ToUint8Array(keyData.publicKey);
                sub = await reg.pushManager.subscribe({
                  userVisibleOnly: true,
                  applicationServerKey: appServerKey.buffer as ArrayBuffer,
                });
              }

              const token = firebaseUser ? await getIdToken() : null;
              const headers: Record<string, string> = { 'Content-Type': 'application/json' };
              if (token) headers.Authorization = `Bearer ${token}`;

              const saveResp = await fetch('/api/push/subscribe', {
                method: 'POST',
                headers,
                body: JSON.stringify({ subscription: sub.toJSON() }),
              });
              if (saveResp.ok) {
                webPushRegistered = true;
              }
            }
          }
        } catch {
          // Preview iframes may restrict PushManager, fall back cleanly to live Notification API
        }
      }

      setIsSubscribed(true);
      try {
        localStorage.setItem(PUSH_OPT_IN_KEY, '1');
      } catch {
        // Ignore storage error
      }
      setStatusMessage(
        webPushRegistered
          ? 'Notificările Web Push sunt active pe acest dispozitiv (inclusiv în fundal).'
          : 'Notificările browser sunt active! Vei primi alerte instant pentru noutăți, filme și meciuri.'
      );
      return true;
    } finally {
      setIsBusy(false);
    }
  }, [firebaseUser, getIdToken]);

  const disablePush = useCallback(async () => {
    setIsBusy(true);
    setStatusMessage(null);
    try {
      if ('serviceWorker' in navigator) {
        try {
          const reg = await navigator.serviceWorker.getRegistration('/sw.js');
          const sub = await reg?.pushManager?.getSubscription();
          if (sub) {
            await fetch('/api/push/unsubscribe', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ endpoint: sub.endpoint }),
            }).catch(() => {});
            await sub.unsubscribe();
          }
        } catch {
          // Ignore SW errors
        }
      }
      setIsSubscribed(false);
      try {
        localStorage.setItem(PUSH_OPT_IN_KEY, '0');
      } catch {
        // Ignore
      }
      setStatusMessage('Notificările push au fost dezactivate pe acest dispozitiv.');
    } finally {
      setIsBusy(false);
    }
  }, []);

  const sendLocalTestNotification = useCallback(async () => {
    const testItem: PushNotificationItem = {
      id: `local_test_${Date.now()}`,
      title: 'SilTV · Notificare de test',
      body: 'Notificările push funcționează corect pe dispozitivul tău!',
      category: 'sistem',
      url: '/sport',
      published: true,
      sentBy: firebaseUser?.uid || 'local',
      createdAt: Date.now(),
    };
    setLiveToast(testItem);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setLiveToast(null), 7000);
    await showNativeBrowserAlert(testItem.title, testItem.body, testItem.url);
  }, [firebaseUser?.uid, showNativeBrowserAlert]);

  const value = useMemo<PushNotificationsContextValue>(
    () => ({
      notifications,
      unreadCount,
      liveToast,
      dismissLiveToast,
      markAllRead,
      permission,
      isSubscribed,
      isBusy,
      statusMessage,
      enablePush,
      disablePush,
      sendLocalTestNotification,
    }),
    [
      notifications,
      unreadCount,
      liveToast,
      dismissLiveToast,
      markAllRead,
      permission,
      isSubscribed,
      isBusy,
      statusMessage,
      enablePush,
      disablePush,
      sendLocalTestNotification,
    ]
  );

  return (
    <PushNotificationsContext.Provider value={value}>
      {children}
    </PushNotificationsContext.Provider>
  );
};

export function usePushNotifications(): PushNotificationsContextValue {
  const ctx = useContext(PushNotificationsContext);
  if (!ctx) {
    throw new Error('usePushNotifications trebuie utilizat în interiorul PushNotificationsProvider.');
  }
  return ctx;
}
