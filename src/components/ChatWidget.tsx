import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { DEFAULT_ADMIN_EMAIL } from '../lib/defaults';
import { useAppConfig } from '../contexts/AppConfigContext';

interface ChatMessage {
  id: string;
  uid: string;
  authorName: string;
  text: string;
  isAdmin: boolean;
  createdAt: number;
}

interface ChatThread {
  userId: string;
  userName: string;
  userEmail: string;
  isGuest?: boolean;
  lastMessage: string;
  lastSenderUid: string;
  lastSenderIsAdmin: boolean;
  unreadByAdmin: boolean;
  unreadByUser: boolean;
  lastMessageAt: number;
  messageCount?: number;
}

interface AppUser {
  uid: string;
  name: string;
  email: string;
  status?: string;
}

const MUTE_STORAGE_KEY = 'siltv_chat_muted';
const VISITOR_ID_STORAGE_KEY = 'siltv_chat_visitor_id_v1';
const VISITOR_NAME_STORAGE_KEY = 'siltv_chat_visitor_name_v1';
const GREETING_DISMISSED_KEY = 'siltv_chat_greeting_dismissed_v1';

const DEFAULT_WHATSAPP_ENV = (import.meta.env.VITE_CONTACT_WHATSAPP || '').trim();

const CLIENT_BOT_UA_RE =
  /googlebot|bingbot|gptbot|oai-searchbot|chatgpt-user|claudebot|perplexitybot|applebot|yandex|baiduspider|semrush|ahrefs|headlesschrome|phantomjs|selenium|puppeteer|playwright|webdriver|lighthouse|pagespeed|\bbots?\b|\bcrawler\b|\bspider\b/i;

let sharedAudioCtx: AudioContext | null = null;
let lastSoundAt = 0;

function isLikelyBotClient(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return true;
  if ((navigator as Navigator & { webdriver?: boolean }).webdriver) return true;
  const ua = navigator.userAgent || '';
  if (!ua || ua.length < 15 || CLIENT_BOT_UA_RE.test(ua)) return true;
  return false;
}

function getOrCreateVisitorId(): string {
  try {
    const existing = localStorage.getItem(VISITOR_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,48}$/.test(existing)) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 24)
        : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(VISITOR_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  }
}

function formatDisplayPhone(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length === 10 && digits.startsWith('0')) {
    return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  }
  if (digits.length === 11 && digits.startsWith('40')) {
    const local = `0${digits.slice(2)}`;
    return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`;
  }
  return rawPhone.trim();
}

function buildWhatsAppLink(rawPhone: string, prefillText: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  if (!digits) return '';
  const intl =
    digits.startsWith('40')
      ? digits
      : digits.startsWith('0') && digits.length === 10
      ? `4${digits}`
      : digits;
  const queryText = prefillText ? `?text=${encodeURIComponent(prefillText)}` : '';
  return `https://wa.me/${intl}${queryText}`;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

function playNotificationSound(muted: boolean) {
  if (muted) return;
  const nowMs = Date.now();
  if (nowMs - lastSoundAt < 400) return;
  lastSoundAt = nowMs;

  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const playTone = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);

      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.18, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    playTone(660, 0, 0.14);
    playTone(880, 0.11, 0.18);
  } catch {
    // ignore audio block errors
  }
}

export default function ChatWidget() {
  const { contactConfig } = useAppConfig();
  const isBot = useMemo(() => isLikelyBotClient(), []);

  const rawWhatsApp = (contactConfig.whatsapp || '').trim() || DEFAULT_WHATSAPP_ENV;
  const whatsappDisplay = formatDisplayPhone(rawWhatsApp);
  const whatsappUrl = buildWhatsAppLink(
    rawWhatsApp,
    'Bună! Am nevoie de ajutor pe SilTV.'
  );

  const [open, setOpen] = useState(false);
  const [user, setUser] = useState<User | null>(auth.currentUser);
  const [isAdmin, setIsAdmin] = useState(false);
  const [visitorId] = useState<string>(() => getOrCreateVisitorId());
  const [guestName, setGuestName] = useState<string>(() => {
    try {
      return localStorage.getItem(VISITOR_NAME_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  const [muted, setMuted] = useState<boolean>(() => {
    try {
      return localStorage.getItem(MUTE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  // Proactive greeting state for real human visitors (non-bot, non-admin)
  const [greetingDismissed, setGreetingDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(GREETING_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [showWelcomePopup, setShowWelcomePopup] = useState(false);

  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [allUsers, setAllUsers] = useState<AppUser[]>([]);
  const [search, setSearch] = useState('');
  const [selectedUser, setSelectedUser] = useState<AppUser | null>(null);
  const [myThread, setMyThread] = useState<ChatThread | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement>(null);
  const mutedRef = useRef(muted);
  const seenThreadsRef = useRef<Map<string, string>>(new Map());
  const adminInitRef = useRef(false);
  const userInitRef = useRef(false);
  const seenUserSigRef = useRef<string | null>(null);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    const onOpen = () => {
      setShowWelcomePopup(false);
      setOpen(true);
    };
    window.addEventListener('siltv:open-chat', onOpen);
    return () => window.removeEventListener('siltv:open-chat', onOpen);
  }, []);

  // Unlock AudioContext on first user interaction
  useEffect(() => {
    const unlock = () => {
      const ctx = getAudioContext();
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Show automatic welcome message ("Cu ce vă pot ajuta?" + WhatsApp) to real human visitors
  useEffect(() => {
    if (isBot || isAdmin || open || greetingDismissed) return;
    let humanDetected = false;
    let shown = false;

    const triggerGreeting = () => {
      if (shown) return;
      shown = true;
      setShowWelcomePopup(true);
    };

    const onHumanSignal = () => {
      if (humanDetected) return;
      humanDetected = true;
      window.setTimeout(triggerGreeting, 1200);
    };

    // Show after 3s on page, or 1.2s after first human interaction (mouse/touch/scroll/key)
    const fallbackTimer = window.setTimeout(triggerGreeting, 3000);
    window.addEventListener('pointermove', onHumanSignal, { passive: true, once: true });
    window.addEventListener('touchstart', onHumanSignal, { passive: true, once: true });
    window.addEventListener('scroll', onHumanSignal, { passive: true, once: true });
    window.addEventListener('keydown', onHumanSignal, { passive: true, once: true });

    return () => {
      window.clearTimeout(fallbackTimer);
      window.removeEventListener('pointermove', onHumanSignal);
      window.removeEventListener('touchstart', onHumanSignal);
      window.removeEventListener('scroll', onHumanSignal);
      window.removeEventListener('keydown', onHumanSignal);
    };
  }, [isBot, isAdmin, open, greetingDismissed]);

  const dismissGreeting = () => {
    setShowWelcomePopup(false);
    setGreetingDismissed(true);
    try {
      sessionStorage.setItem(GREETING_DISMISSED_KEY, '1');
    } catch {
      // ignore
    }
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    mutedRef.current = next;
    try {
      localStorage.setItem(MUTE_STORAGE_KEY, next ? '1' : '0');
    } catch {
      // ignore
    }
    if (!next) {
      playNotificationSound(false);
    }
  };

  useEffect(() => {
    return onAuthStateChanged(auth, (u) => {
      setUser(u);
      setSelectedUser(null);
      setMessages([]);
      setError(null);
      adminInitRef.current = false;
      seenThreadsRef.current = new Map();
      userInitRef.current = false;
      seenUserSigRef.current = null;
    });
  }, []);

  useEffect(() => {
    if (!user) {
      setIsAdmin(false);
      return;
    }
    if (DEFAULT_ADMIN_EMAIL && (user.email || '').toLowerCase() === DEFAULT_ADMIN_EMAIL) {
      setIsAdmin(true);
      return;
    }
    let cancelled = false;
    getDoc(doc(db, 'admins', user.uid))
      .then((snap) => {
        if (!cancelled) setIsAdmin(snap.exists());
      })
      .catch(() => {
        if (!cancelled) setIsAdmin(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const buildAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const headers: Record<string, string> = {
      'x-chat-visitor-id': visitorId,
    };
    const activeUser = auth.currentUser;
    if (activeUser) {
      try {
        const token = await activeUser.getIdToken();
        if (token) headers.Authorization = `Bearer ${token}`;
      } catch {
        // Fallback to visitor header
      }
    }
    return headers;
  }, [visitorId]);

  // Admin: load registered Firestore users for initiating new chats
  useEffect(() => {
    if (!user || !isAdmin) {
      setAllUsers([]);
      return;
    }
    const qUsers = query(collection(db, 'users'), limit(200));
    return onSnapshot(
      qUsers,
      (snap) => {
        const list: AppUser[] = snap.docs
          .filter((d) => d.id !== user.uid)
          .map((d) => {
            const data = d.data() as {
              displayName?: string | null;
              email?: string;
              status?: string;
            };
            const email = (data.email || '').trim();
            const name =
              (data.displayName || email.split('@')[0] || 'Utilizator').trim() ||
              'Utilizator';
            return {
              uid: d.id,
              name,
              email,
              status: data.status,
            };
          })
          .sort((a, b) => a.name.localeCompare(b.name, 'ro'));
        setAllUsers(list);
      },
      () => {
        // Non-fatal
      }
    );
  }, [user, isAdmin]);

  // Admin polling: threads + active conversation messages
  const fetchAdminChat = useCallback(async () => {
    if (!user || !isAdmin) return;
    try {
      const headers = await buildAuthHeaders();
      const qs = selectedUser?.uid
        ? `?threadId=${encodeURIComponent(selectedUser.uid)}`
        : '';
      const res = await fetch(`/api/admin/chat/threads${qs}`, {
        headers,
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        threads?: ChatThread[];
        messages?: ChatMessage[];
      };
      const list = Array.isArray(data.threads) ? data.threads : [];

      if (!adminInitRef.current) {
        adminInitRef.current = true;
        list.forEach((t) => {
          seenThreadsRef.current.set(t.userId, `${t.lastMessageAt}|${t.lastMessage}`);
        });
      } else {
        let shouldRing = false;
        list.forEach((t) => {
          const sig = `${t.lastMessageAt}|${t.lastMessage}`;
          const prev = seenThreadsRef.current.get(t.userId);
          if (prev !== sig) {
            seenThreadsRef.current.set(t.userId, sig);
            if (t.lastMessageAt > 0 && !t.lastSenderIsAdmin) {
              shouldRing = true;
            }
          }
        });
        if (shouldRing) {
          playNotificationSound(mutedRef.current);
        }
      }

      setThreads(list);
      if (selectedUser?.uid && Array.isArray(data.messages)) {
        setMessages(data.messages);
      }
      setError(null);
    } catch {
      // Keep previous state on transient network hiccup
    }
  }, [user, isAdmin, selectedUser, buildAuthHeaders]);

  useEffect(() => {
    if (!user || !isAdmin) return;
    void fetchAdminChat();
    const intervalMs = open ? 3500 : 12000;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchAdminChat();
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [user, isAdmin, open, fetchAdminChat]);

  // Visitor / regular user polling: own conversation
  const fetchVisitorChat = useCallback(async () => {
    if (isBot || isAdmin) return;
    try {
      const headers = await buildAuthHeaders();
      const res = await fetch('/api/chat/my', {
        headers,
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        thread?: ChatThread | null;
        messages?: ChatMessage[];
      };
      const t = data.thread || null;
      if (t) {
        const sig = `${t.lastMessageAt}|${t.lastMessage}`;
        if (!userInitRef.current) {
          userInitRef.current = true;
          seenUserSigRef.current = sig;
        } else if (seenUserSigRef.current !== sig) {
          seenUserSigRef.current = sig;
          if (t.lastMessageAt > 0 && t.lastSenderIsAdmin) {
            playNotificationSound(mutedRef.current);
          }
        }
      } else {
        userInitRef.current = true;
      }
      setMyThread(t);
      if (Array.isArray(data.messages)) {
        setMessages(data.messages);
      }
      setError(null);
    } catch {
      // ignore transient errors
    }
  }, [isBot, isAdmin, buildAuthHeaders]);

  useEffect(() => {
    if (isBot || isAdmin) return;
    void fetchVisitorChat();
    const intervalMs = open ? 4000 : 15000;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchVisitorChat();
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isBot, isAdmin, open, fetchVisitorChat]);

  // Mark messages read when conversation is open
  useEffect(() => {
    if (!open || isBot) return;
    if (isAdmin && selectedUser?.uid) {
      const current = threads.find((t) => t.userId === selectedUser.uid);
      if (current?.unreadByAdmin) {
        buildAuthHeaders()
          .then((headers) =>
            fetch('/api/admin/chat/read', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...headers },
              body: JSON.stringify({ threadId: selectedUser.uid }),
            })
          )
          .then(() => {
            setThreads((prev) =>
              prev.map((t) =>
                t.userId === selectedUser.uid ? { ...t, unreadByAdmin: false } : t
              )
            );
          })
          .catch(() => {});
      }
    } else if (!isAdmin && myThread?.unreadByUser) {
      buildAuthHeaders()
        .then((headers) =>
          fetch('/api/chat/read', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...headers },
            body: JSON.stringify({}),
          })
        )
        .then(() => {
          setMyThread((prev) => (prev ? { ...prev, unreadByUser: false } : prev));
        })
        .catch(() => {});
    }
  }, [open, isBot, isAdmin, selectedUser, threads, myThread, buildAuthHeaders]);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, open, selectedUser]);

  const filteredThreads = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter(
      (t) =>
        t.userName.toLowerCase().includes(q) ||
        t.userEmail.toLowerCase().includes(q) ||
        t.lastMessage.toLowerCase().includes(q)
    );
  }, [threads, search]);

  const usersWithoutThread = useMemo(() => {
    const existingIds = new Set(threads.map((t) => t.userId));
    const q = search.trim().toLowerCase();
    return allUsers.filter((u) => {
      if (existingIds.has(u.uid)) return false;
      if (!q) return true;
      return u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
    });
  }, [allUsers, threads, search]);

  if (isBot) return null;

  const myUid = user?.uid || `guest_${visitorId}`;
  const unreadThreads = isAdmin ? threads.filter((t) => t.unreadByAdmin) : [];
  const unreadCount = isAdmin
    ? unreadThreads.length
    : myThread?.unreadByUser
    ? 1
    : showWelcomePopup
    ? 1
    : 0;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = text.trim().slice(0, 500);
    if (!clean || sending) return;

    setSending(true);
    setError(null);
    try {
      const headers = await buildAuthHeaders();
      if (isAdmin) {
        if (!selectedUser?.uid) return;
        const res = await fetch('/api/admin/chat/reply', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify({
            threadId: selectedUser.uid,
            targetName: selectedUser.name,
            targetEmail: selectedUser.email,
            text: clean,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          message?: ChatMessage;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Nu s-a putut trimite răspunsul.');
        }
        if (data.message) {
          setMessages((prev) => [...prev, data.message!]);
        }
        setText('');
        void fetchAdminChat();
      } else {
        const cleanGuestName = guestName.trim().slice(0, 80);
        if (!user && cleanGuestName) {
          try {
            localStorage.setItem(VISITOR_NAME_STORAGE_KEY, cleanGuestName);
          } catch {
            // ignore
          }
        }
        const res = await fetch('/api/chat/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify({
            text: clean,
            authorName: cleanGuestName || undefined,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          message?: ChatMessage;
          thread?: ChatThread;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Nu s-a putut trimite mesajul.');
        }
        if (data.message) {
          setMessages((prev) => [...prev, data.message!]);
        }
        if (data.thread) {
          setMyThread(data.thread);
        }
        setText('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nu s-a putut trimite mesajul.');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = async (msgId: string) => {
    try {
      const headers = await buildAuthHeaders();
      if (isAdmin && selectedUser?.uid) {
        await fetch('/api/admin/chat/message', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify({ threadId: selectedUser.uid, messageId: msgId }),
        });
        setMessages((prev) => prev.filter((m) => m.id !== msgId));
        void fetchAdminChat();
      } else if (!isAdmin) {
        await fetch('/api/chat/message', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify({ messageId: msgId }),
        });
        setMessages((prev) => prev.filter((m) => m.id !== msgId));
      }
    } catch {
      // ignore
    }
  };

  const handleDeleteThread = async (threadId: string) => {
    if (!isAdmin) return;
    try {
      const headers = await buildAuthHeaders();
      await fetch('/api/admin/chat/thread', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ threadId }),
      });
      setThreads((prev) => prev.filter((t) => t.userId !== threadId));
      if (selectedUser?.uid === threadId) {
        setSelectedUser(null);
        setMessages([]);
      }
    } catch {
      // ignore
    }
  };

  const formatTime = (ts?: number) => {
    if (!ts || !Number.isFinite(ts)) return '';
    return new Date(ts).toLocaleTimeString('ro-RO', {
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const openThreadFromPopup = () => {
    if (isAdmin && unreadThreads[0]) {
      const t = unreadThreads[0];
      setSelectedUser({
        uid: t.userId,
        name: t.userName,
        email: t.userEmail,
      });
    }
    setShowWelcomePopup(false);
    setOpen(true);
  };

  if (!open) {
    const adminOrReplyTitle = isAdmin
      ? unreadThreads[0]
        ? `Mesaj nou de la ${unreadThreads[0].userName}`
        : null
      : myThread?.unreadByUser
      ? 'Mesaj nou de la Admin'
      : null;

    const adminOrReplyText = isAdmin
      ? unreadThreads[0]?.lastMessage || null
      : myThread?.unreadByUser
      ? myThread.lastMessage
      : null;

    const showProactiveCard = !isAdmin && !adminOrReplyTitle && showWelcomePopup;

    return (
      <div
        style={{
          position: 'fixed',
          bottom: 20,
          right: 20,
          zIndex: 9999,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-end',
          gap: 10,
        }}
      >
        {adminOrReplyTitle && adminOrReplyText && (
          <div
            onClick={openThreadFromPopup}
            style={{
              maxWidth: 290,
              background: '#1e3a8a',
              color: '#ffffff',
              border: '1px solid #3b82f6',
              borderRadius: 12,
              padding: '10px 13px',
              fontSize: 13,
              cursor: 'pointer',
              boxShadow: '0 8px 24px rgba(0,0,0,0.55)',
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 700, color: '#93c5fd', marginBottom: 3 }}>
              {adminOrReplyTitle}
            </div>
            <div style={{ wordBreak: 'break-word' }}>{adminOrReplyText}</div>
          </div>
        )}

        {showProactiveCard && (
          <div
            style={{
              width: 300,
              maxWidth: 'calc(100vw - 32px)',
              background: '#0f172a',
              color: '#f8fafc',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              borderRadius: 14,
              padding: '12px 14px',
              boxShadow: '0 12px 32px rgba(0,0,0,0.6)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 999,
                    background: '#22c55e',
                    display: 'inline-block',
                    boxShadow: '0 0 8px #22c55e',
                  }}
                />
                <span style={{ fontSize: 12, fontWeight: 700, color: '#38bdf8' }}>
                  Suport SilTV • Online
                </span>
              </div>
              <button
                type="button"
                onClick={dismissGreeting}
                aria-label="Închide mesajul"
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#94a3b8',
                  cursor: 'pointer',
                  fontSize: 15,
                  lineHeight: 1,
                  padding: 2,
                }}
              >
                ✕
              </button>
            </div>

            <div style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.35, color: '#ffffff' }}>
              Cu ce vă pot ajuta?
            </div>

            <div style={{ fontSize: 12.5, lineHeight: 1.45, color: '#cbd5e1' }}>
              {whatsappDisplay
                ? `Scrie-ne aici în chat sau contactează-ne direct pe WhatsApp la ${whatsappDisplay}.`
                : 'Scrie-ne un mesaj în chat și îți răspundem cât mai rapid.'}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, paddingTop: 2 }}>
              {whatsappUrl && (
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    flex: 1,
                    minWidth: 135,
                    background: '#16a34a',
                    color: '#ffffff',
                    textDecoration: 'none',
                    borderRadius: 8,
                    padding: '8px 10px',
                    fontSize: 12,
                    fontWeight: 700,
                    textAlign: 'center',
                    whiteSpace: 'nowrap',
                  }}
                >
                  WhatsApp {whatsappDisplay}
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  setShowWelcomePopup(false);
                  setOpen(true);
                }}
                style={{
                  background: '#2563eb',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: 8,
                  padding: '8px 12px',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                Scrie aici
              </button>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            setShowWelcomePopup(false);
            setOpen(true);
          }}
          title={isAdmin ? 'Chat Admin' : 'Suport & WhatsApp'}
          aria-label={isAdmin ? 'Chat Admin' : 'Suport & WhatsApp'}
          style={{
            position: 'relative',
            background: '#2563eb',
            color: '#ffffff',
            border: 'none',
            borderRadius: 999,
            width: 50,
            height: 50,
            padding: 0,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            fontWeight: 600,
            fontSize: 21,
            boxShadow: '0 6px 18px rgba(0,0,0,0.48)',
          }}
        >
          💬
          {unreadCount > 0 && (
            <span
              style={{
                position: 'absolute',
                top: -5,
                right: -5,
                background: '#ef4444',
                color: '#ffffff',
                borderRadius: 999,
                minWidth: 20,
                height: 20,
                padding: '0 5px',
                fontSize: 11,
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {unreadCount}
            </span>
          )}
        </button>
      </div>
    );
  }

  const showAdminList = isAdmin && !selectedUser;

  return (
    <div
      style={{
        position: 'fixed',
        bottom: 20,
        right: 20,
        zIndex: 9999,
        width: 350,
        maxWidth: 'calc(100vw - 24px)',
        height: 490,
        maxHeight: 'calc(100vh - 90px)',
        background: '#111827',
        color: '#f9fafb',
        borderRadius: 14,
        border: '1px solid #374151',
        display: 'flex',
        flexDirection: 'column',
        boxShadow: '0 12px 34px rgba(0,0,0,0.6)',
        overflow: 'hidden',
        fontFamily: 'inherit',
      }}
    >
      {/* Header */}
      <div
        style={{
          padding: '10px 14px',
          background: '#1f2937',
          borderBottom: '1px solid #374151',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          {isAdmin && selectedUser && (
            <button
              type="button"
              onClick={() => {
                setSelectedUser(null);
                setMessages([]);
              }}
              style={{
                background: '#374151',
                border: 'none',
                color: '#ffffff',
                borderRadius: 6,
                padding: '3px 8px',
                cursor: 'pointer',
                fontSize: 13,
              }}
            >
              ←
            </button>
          )}
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: 14,
                fontWeight: 700,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {showAdminList
                ? '💬 Conversații Suport'
                : isAdmin
                ? selectedUser?.name
                : '💬 Suport SilTV'}
            </div>
            {isAdmin && selectedUser?.email && (
              <div
                style={{
                  fontSize: 11,
                  color: '#9ca3af',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {selectedUser.email}
              </div>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            onClick={toggleMute}
            title={muted ? 'Activează sunetul' : 'Oprește sunetul'}
            style={{
              background: 'none',
              border: 'none',
              color: muted ? '#6b7280' : '#93c5fd',
              cursor: 'pointer',
              fontSize: 16,
              lineHeight: 1,
              padding: 2,
            }}
          >
            {muted ? '🔇' : '🔊'}
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Închide chat"
            style={{
              background: 'none',
              border: 'none',
              color: '#9ca3af',
              cursor: 'pointer',
              fontSize: 18,
              lineHeight: 1,
            }}
          >
            ✕
          </button>
        </div>
      </div>

      {/* Direct WhatsApp Strip for Visitors & Users */}
      {!isAdmin && whatsappUrl && (
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '8px 12px',
            background: 'rgba(22, 163, 74, 0.16)',
            borderBottom: '1px solid rgba(34, 197, 94, 0.25)',
            color: '#dcfce7',
            textDecoration: 'none',
            fontSize: 12,
          }}
        >
          <span>
            Contact rapid pe <strong>WhatsApp</strong>
          </span>
          <span
            style={{
              background: '#16a34a',
              color: '#ffffff',
              padding: '3px 9px',
              borderRadius: 999,
              fontWeight: 700,
              fontSize: 11.5,
              whiteSpace: 'nowrap',
            }}
          >
            {whatsappDisplay}
          </span>
        </a>
      )}

      {showAdminList ? (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div style={{ padding: 8, borderBottom: '1px solid #374151' }}>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Caută vizitator sau utilizator..."
              style={{
                width: '100%',
                boxSizing: 'border-box',
                background: '#1f2937',
                color: '#ffffff',
                border: '1px solid #374151',
                borderRadius: 6,
                padding: '7px 10px',
                fontSize: 13,
                outline: 'none',
              }}
            />
          </div>

          <div
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: 8,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            {error && (
              <div style={{ fontSize: 12, color: '#f87171', padding: '4px 6px' }}>{error}</div>
            )}

            {filteredThreads.length > 0 && (
              <>
                <div style={{ fontSize: 11, color: '#9ca3af', fontWeight: 600, padding: '2px 4px' }}>
                  CONVERSAȚII ACTIVE
                </div>
                {filteredThreads.map((t) => (
                  <div
                    key={t.userId}
                    style={{
                      display: 'flex',
                      alignItems: 'stretch',
                      gap: 4,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedUser({
                          uid: t.userId,
                          name: t.userName,
                          email: t.userEmail,
                        })
                      }
                      style={{
                        flex: 1,
                        minWidth: 0,
                        textAlign: 'left',
                        background: t.unreadByAdmin ? '#1e3a8a' : '#1f2937',
                        border: t.unreadByAdmin
                          ? '1px solid #3b82f6'
                          : '1px solid #374151',
                        color: '#f9fafb',
                        borderRadius: 8,
                        padding: '8px 10px',
                        cursor: 'pointer',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          marginBottom: 2,
                          gap: 6,
                        }}
                      >
                        <span style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {t.unreadByAdmin ? '🔴 ' : ''}
                          {t.userName}
                          {t.isGuest ? ' (Vizitator)' : ''}
                        </span>
                        <span style={{ fontSize: 10, color: '#9ca3af', flexShrink: 0 }}>
                          {formatTime(t.lastMessageAt)}
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: 12,
                          color: '#d1d5db',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {t.lastSenderIsAdmin ? 'Tu: ' : ''}
                        {t.lastMessage}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteThread(t.userId)}
                      title="Șterge conversația"
                      style={{
                        background: '#1f2937',
                        border: '1px solid #374151',
                        color: '#fca5a5',
                        borderRadius: 8,
                        padding: '0 8px',
                        cursor: 'pointer',
                        fontSize: 12,
                      }}
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </>
            )}

            {usersWithoutThread.length > 0 && (
              <>
                <div style={{ fontSize: 11, color: '#9ca3af', fontWeight: 600, padding: '6px 4px 2px' }}>
                  INIȚIAZĂ CHAT NOU
                </div>
                {usersWithoutThread.map((u) => (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() => setSelectedUser(u)}
                    style={{
                      textAlign: 'left',
                      background: '#1f2937',
                      border: '1px solid #374151',
                      color: '#f9fafb',
                      borderRadius: 8,
                      padding: '8px 10px',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{u.name}</div>
                    <div style={{ fontSize: 11, color: '#9ca3af' }}>{u.email}</div>
                  </button>
                ))}
              </>
            )}

            {filteredThreads.length === 0 && usersWithoutThread.length === 0 && !error && (
              <div style={{ fontSize: 12, color: '#9ca3af', textAlign: 'center', marginTop: 24 }}>
                Nicio conversație încă.
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          <div
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            {error && (
              <div style={{ fontSize: 12, color: '#f87171', padding: '4px 6px' }}>{error}</div>
            )}

            {/* Automatic Welcome Bubble inside Chat for Visitors / Users */}
            {!isAdmin && (
              <div
                style={{
                  alignSelf: 'flex-start',
                  maxWidth: '90%',
                  background: '#1f2937',
                  border: '1px solid #3b82f6',
                  padding: '9px 11px',
                  borderRadius: 10,
                  fontSize: 13,
                  lineHeight: 1.45,
                }}
              >
                <div style={{ fontSize: 10.5, fontWeight: 700, color: '#fbbf24', marginBottom: 4 }}>
                  Suport SilTV
                </div>
                <div>
                  Bună! <strong>Cu ce vă pot ajuta?</strong>
                  {whatsappDisplay ? (
                    <>
                      {' '}
                      Îmi puteți scrie direct aici sau mă puteți contacta pe WhatsApp la{' '}
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ color: '#4ade80', fontWeight: 700, textDecoration: 'underline' }}
                      >
                        {whatsappDisplay}
                      </a>
                      .
                    </>
                  ) : (
                    ' Scrie un mesaj mai jos și îți răspundem imediat.'
                  )}
                </div>
              </div>
            )}

            {isAdmin && messages.length === 0 && !error && (
              <div style={{ fontSize: 12, color: '#9ca3af', textAlign: 'center', marginTop: 24 }}>
                Trimite primul mesaj către {selectedUser?.name}.
              </div>
            )}

            {messages.map((m) => {
              const isMine = isAdmin ? m.isAdmin : m.uid === myUid && !m.isAdmin;
              return (
                <div
                  key={m.id}
                  style={{
                    alignSelf: isMine ? 'flex-end' : 'flex-start',
                    maxWidth: '86%',
                    background: isMine ? '#1d4ed8' : '#1f2937',
                    border: m.isAdmin && !isMine ? '1px solid #3b82f6' : '1px solid transparent',
                    padding: '7px 10px',
                    borderRadius: 10,
                    fontSize: 13,
                    wordBreak: 'break-word',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                      fontSize: 10,
                      color: isMine ? '#bfdbfe' : m.isAdmin ? '#fbbf24' : '#93c5fd',
                      marginBottom: 3,
                    }}
                  >
                    <span style={{ fontWeight: 600 }}>{isMine ? 'Tu' : m.authorName}</span>
                    <span
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        color: isMine ? '#dbeafe' : '#9ca3af',
                      }}
                    >
                      {formatTime(m.createdAt)}
                      {(isAdmin || isMine) && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteMessage(m.id)}
                          title="Șterge mesajul"
                          style={{
                            background: 'none',
                            border: 'none',
                            color: '#fca5a5',
                            cursor: 'pointer',
                            padding: 0,
                            fontSize: 11,
                          }}
                        >
                          ✕
                        </button>
                      )}
                    </span>
                  </div>
                  <div>{m.text}</div>
                </div>
              );
            })}
            <div ref={endRef} />
          </div>

          {!isAdmin && !user && (
            <div
              style={{
                padding: '6px 8px 0',
                background: '#111827',
                borderTop: '1px solid #1f2937',
              }}
            >
              <input
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                maxLength={60}
                placeholder="Numele tău (opțional)"
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  background: '#1f2937',
                  color: '#e5e7eb',
                  border: '1px solid #374151',
                  borderRadius: 6,
                  padding: '5px 9px',
                  fontSize: 12,
                  outline: 'none',
                }}
              />
            </div>
          )}

          <form
            onSubmit={handleSend}
            style={{
              display: 'flex',
              padding: 8,
              borderTop: '1px solid #374151',
              gap: 6,
              background: '#111827',
            }}
          >
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={500}
              placeholder="Scrie un mesaj..."
              style={{
                flex: 1,
                background: '#1f2937',
                color: '#ffffff',
                border: '1px solid #374151',
                borderRadius: 6,
                padding: '7px 10px',
                fontSize: 13,
                outline: 'none',
              }}
            />
            <button
              type="submit"
              disabled={sending || !text.trim()}
              style={{
                background: '#2563eb',
                color: '#ffffff',
                border: 'none',
                borderRadius: 6,
                padding: '7px 12px',
                cursor: 'pointer',
                opacity: sending || !text.trim() ? 0.5 : 1,
              }}
            >
              ➤
            </button>
          </form>
        </>
      )}
    </div>
  );
}
