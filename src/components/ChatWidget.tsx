import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { DEFAULT_ADMIN_EMAIL } from '../lib/defaults';

interface ChatMessage {
  id: string;
  uid: string;
  authorName: string;
  text: string;
  isAdmin: boolean;
  createdAt?: Timestamp | null;
}

interface ChatThread {
  userId: string;
  userName: string;
  userEmail: string;
  lastMessage: string;
  lastSenderUid: string;
  lastSenderIsAdmin: boolean;
  unreadByAdmin: boolean;
  unreadByUser: boolean;
  lastMessageAt?: Timestamp | null;
}

interface AppUser {
  uid: string;
  name: string;
  email: string;
  status?: string;
}

const MUTE_STORAGE_KEY = 'siltv_chat_muted';

let sharedAudioCtx: AudioContext | null = null;
let lastSoundAt = 0;
let seenThreadsMap = new Map<string, string>();
let adminInitState = false;
let userInitState = false;
let seenUserSigState: string | null = null;
let mutedGlobal = false;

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
  } catch (err) {
    console.warn('Chat sound error:', err);
  }
}

export default function ChatWidget() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener('siltv:open-chat', onOpen);
    return () => window.removeEventListener('siltv:open-chat', onOpen);
  }, []);
  const [user, setUser] = useState<User | null>(auth.currentUser);
  const [isAdmin, setIsAdmin] = useState(false);

  const [muted, setMuted] = useState<boolean>(() => {
    try {
      return localStorage.getItem(MUTE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });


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


  useEffect(() => {
    mutedGlobal = muted;
  }, [muted]);

  // Deblochează AudioContext la prima interacțiune pe pagină (cerință a browserelor)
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

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    mutedGlobal = next;
    try {
      localStorage.setItem(MUTE_STORAGE_KEY, next ? '1' : '0');
    } catch {
      // ignore storage errors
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
      adminInitState = false;
      seenThreadsMap = new Map();
      userInitState = false;
      seenUserSigState = null;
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

  useEffect(() => {
    if (!user || !isAdmin) {
      setThreads([]);
      setAllUsers([]);
      adminInitState = false;
      seenThreadsMap = new Map();
      return;
    }

    adminInitState = false;
    seenThreadsMap = new Map();

    const qThreads = query(
      collection(db, 'privateChats'),
      orderBy('lastMessageAt', 'desc'),
      limit(100)
    );
    const unsubThreads = onSnapshot(
      qThreads,
      (snap) => {
        const list = snap.docs.map((d) => ({
          ...(d.data() as ChatThread),
          userId: d.id,
        }));

        if (!adminInitState) {
          adminInitState = true;
          list.forEach((t) => {
            const ts = t.lastMessageAt?.toMillis?.() ?? 0;
            seenThreadsMap.set(t.userId, `${ts}|${t.lastMessage}`);
          });
        } else {
          let shouldRing = false;
          list.forEach((t) => {
            const ts = t.lastMessageAt?.toMillis?.() ?? 0;
            const sig = `${ts}|${t.lastMessage}`;
            const prev = seenThreadsMap.get(t.userId);
            if (prev !== sig) {
              seenThreadsMap.set(t.userId, sig);
              if (ts > 0 && t.lastSenderUid !== user.uid && !t.lastSenderIsAdmin) {
                shouldRing = true;
              }
            }
          });
          if (shouldRing) {
            playNotificationSound(mutedGlobal);
          }
        }

        setThreads(list);
        setError(null);
      },
      (err) => {
        console.error('Admin threads listener error:', err);
        setError('Lipsește regula privateChats în Firestore Rules.');
      }
    );

    const qUsers = query(collection(db, 'users'), limit(200));
    const unsubUsers = onSnapshot(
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
      (err) => {
        console.error('Admin users listener error:', err);
      }
    );

    return () => {
      unsubThreads();
      unsubUsers();
    };
  }, [user, isAdmin]);

  useEffect(() => {
    if (!user || isAdmin) {
      setMyThread(null);
      userInitState = false;
      seenUserSigState = null;
      return;
    }

    userInitState = false;
    seenUserSigState = null;

    return onSnapshot(
      doc(db, 'privateChats', user.uid),
      (snap) => {
        if (snap.exists()) {
          const data = { ...(snap.data() as ChatThread), userId: snap.id };
          const ts = data.lastMessageAt?.toMillis?.() ?? 0;
          const sig = `${ts}|${data.lastMessage}`;

          if (!userInitState) {
            userInitState = true;
            seenUserSigState = sig;
          } else if (seenUserSigState !== sig) {
            seenUserSigState = sig;
            if (ts > 0 && data.lastSenderUid !== user.uid && data.lastSenderIsAdmin) {
              playNotificationSound(mutedGlobal);
            }
          }

          setMyThread(data);
        } else {
          userInitState = true;
          seenUserSigState = null;
          setMyThread(null);
        }
        setError(null);
      },
      (err) => {
        console.error('User thread listener error:', err);
        setError('Lipsește regula privateChats în Firestore Rules.');
      }
    );
  }, [user, isAdmin]);

  const activeChatUid = useMemo(() => {
    if (!user) return null;
    return isAdmin ? selectedUser?.uid || null : user.uid;
  }, [user, isAdmin, selectedUser]);

  useEffect(() => {
    if (!user || !open || !activeChatUid) {
      setMessages([]);
      return;
    }

    const qMsgs = query(
      collection(db, 'privateChats', activeChatUid, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(50)
    );

    return onSnapshot(
      qMsgs,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) }))
          .reverse();
        setMessages(list);
        setError(null);
      },
      (err) => {
        console.error('Messages listener error:', err);
        setError('Nu se pot încărca mesajele.');
      }
    );
  }, [user, open, activeChatUid]);

  useEffect(() => {
    if (!user || !open || !activeChatUid) return;

    if (isAdmin) {
      const current = threads.find((t) => t.userId === activeChatUid);
      if (current?.unreadByAdmin) {
        updateDoc(doc(db, 'privateChats', activeChatUid), {
          unreadByAdmin: false,
          updatedAt: serverTimestamp(),
        }).catch((err) => console.error('Mark read admin error:', err));
      }
    } else if (myThread?.unreadByUser) {
      updateDoc(doc(db, 'privateChats', user.uid), {
        unreadByUser: false,
        updatedAt: serverTimestamp(),
      }).catch((err) => console.error('Mark read user error:', err));
    }
  }, [user, open, activeChatUid, isAdmin, threads, myThread]);

  useEffect(() => {
    if (open && activeChatUid) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, open, activeChatUid]);

  const filteredThreads = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter(
      (t) =>
        t.userName.toLowerCase().includes(q) ||
        t.userEmail.toLowerCase().includes(q)
    );
  }, [threads, search]);

  const usersWithoutThread = useMemo(() => {
    const existingIds = new Set(threads.map((t) => t.userId));
    const q = search.trim().toLowerCase();
    return allUsers.filter((u) => {
      if (existingIds.has(u.uid)) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
      );
    });
  }, [allUsers, threads, search]);

  if (!user) return null;

  const unreadThreads = isAdmin ? threads.filter((t) => t.unreadByAdmin) : [];
  const unreadCount = isAdmin
    ? unreadThreads.length
    : myThread?.unreadByUser
    ? 1
    : 0;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = text.trim().slice(0, 300);
    if (!clean || sending || !activeChatUid) return;

    const targetName = isAdmin
      ? (selectedUser?.name || 'Utilizator').trim().slice(0, 120) || 'Utilizator'
      : (user.displayName || user.email?.split('@')[0] || 'Utilizator')
          .trim()
          .slice(0, 120) || 'Utilizator';

    const targetEmail = isAdmin
      ? (selectedUser?.email || '').trim().slice(0, 254)
      : (user.email || '').trim().slice(0, 254);

    const authorName = isAdmin ? 'Admin' : targetName.slice(0, 80);

    setSending(true);
    try {
      await addDoc(collection(db, 'privateChats', activeChatUid, 'messages'), {
        uid: user.uid,
        authorName,
        text: clean,
        isAdmin,
        createdAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'privateChats', activeChatUid), {
        userId: activeChatUid,
        userName: targetName,
        userEmail: targetEmail,
        lastMessage: clean,
        lastSenderUid: user.uid,
        lastSenderIsAdmin: isAdmin,
        unreadByAdmin: !isAdmin,
        unreadByUser: isAdmin,
        lastMessageAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setText('');
      setError(null);
    } catch (err) {
      console.error('Private chat send error:', err);
      setError('Nu s-a putut trimite mesajul.');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = async (msgId: string) => {
    if (!activeChatUid) return;
    try {
      await deleteDoc(doc(db, 'privateChats', activeChatUid, 'messages', msgId));
    } catch (err) {
      console.error('Delete message error:', err);
    }
  };

  const formatTime = (ts?: Timestamp | null) => {
    if (!ts || typeof ts.toDate !== 'function') return '...';
    return ts.toDate().toLocaleTimeString('ro-RO', {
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
    setOpen(true);
  };

  if (!open) {
    const popupTitle = isAdmin
      ? unreadThreads[0]
        ? `Mesaj nou de la ${unreadThreads[0].userName}`
        : null
      : myThread?.unreadByUser
      ? 'Mesaj nou de la Admin'
      : null;

    const popupText = isAdmin
      ? unreadThreads[0]?.lastMessage || null
      : myThread?.unreadByUser
      ? myThread.lastMessage
      : null;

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
          gap: 8,
        }}
      >
        {popupTitle && popupText && (
          <div
            onClick={openThreadFromPopup}
            style={{
              maxWidth: 280,
              background: '#1e3a8a',
              color: '#ffffff',
              border: '1px solid #3b82f6',
              borderRadius: 10,
              padding: '8px 12px',
              fontSize: 13,
              cursor: 'pointer',
              boxShadow: '0 6px 20px rgba(0,0,0,0.5)',
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 700, color: '#93c5fd', marginBottom: 2 }}>
              {popupTitle}
            </div>
            <div style={{ wordBreak: 'break-word' }}>{popupText}</div>
          </div>
        )}

        <button
          type="button"
          onClick={() => setOpen(true)}
          title={isAdmin ? 'Chat Admin' : 'Suport Admin'}
          aria-label={isAdmin ? 'Chat Admin' : 'Suport Admin'}
          style={{
            position: 'relative',
            background: '#2563eb',
            color: '#ffffff',
            border: 'none',
            borderRadius: 999,
            width: 46,
            height: 46,
            padding: 0,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            fontWeight: 600,
            fontSize: 19,
            boxShadow: '0 4px 14px rgba(0,0,0,0.45)',
          }}
        >
          💬
          {unreadCount > 0 && (
            <span
              style={{
                position: 'absolute',
                top: -6,
                right: -6,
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
        width: 340,
        maxWidth: 'calc(100vw - 32px)',
        height: 460,
        background: '#111827',
        color: '#f9fafb',
        borderRadius: 12,
        border: '1px solid #374151',
        display: 'flex',
        flexDirection: 'column',
        boxShadow: '0 10px 30px rgba(0,0,0,0.55)',
        overflow: 'hidden',
        fontFamily: 'inherit',
      }}
    >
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
              onClick={() => setSelectedUser(null)}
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
                ? '💬 Conversații Utilizatori'
                : isAdmin
                ? selectedUser?.name
                : '💬 Chat cu Admin'}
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

      {showAdminList ? (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div style={{ padding: 8, borderBottom: '1px solid #374151' }}>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Caută utilizator după nume sau email..."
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

          <div style={{ flex: 1, overflowY: 'auto', padding: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {error && (
              <div style={{ fontSize: 12, color: '#f87171', padding: '4px 6px' }}>
                {error}
              </div>
            )}

            {filteredThreads.length > 0 && (
              <>
                <div style={{ fontSize: 11, color: '#9ca3af', fontWeight: 600, padding: '2px 4px' }}>
                  CONVERSAȚII ACTIVE
                </div>
                {filteredThreads.map((t) => (
                  <button
                    key={t.userId}
                    type="button"
                    onClick={() =>
                      setSelectedUser({
                        uid: t.userId,
                        name: t.userName,
                        email: t.userEmail,
                      })
                    }
                    style={{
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
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
                      <span style={{ fontSize: 13, fontWeight: 600 }}>
                        {t.unreadByAdmin ? '🔴 ' : ''}
                        {t.userName}
                      </span>
                      <span style={{ fontSize: 10, color: '#9ca3af' }}>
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
                Niciun utilizator găsit.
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
              <div style={{ fontSize: 12, color: '#f87171', padding: '4px 6px' }}>
                {error}
              </div>
            )}
            {messages.length === 0 && !error && (
              <div style={{ fontSize: 12, color: '#9ca3af', textAlign: 'center', marginTop: 24 }}>
                {isAdmin
                  ? `Trimite primul mesaj către ${selectedUser?.name}.`
                  : 'Scrie un mesaj privat către Admin.'}
              </div>
            )}
            {messages.map((m) => {
              const isMine = m.uid === user.uid;
              return (
                <div
                  key={m.id}
                  style={{
                    alignSelf: isMine ? 'flex-end' : 'flex-start',
                    maxWidth: '85%',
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
                    <span style={{ fontWeight: 600 }}>
                      {isMine ? 'Tu' : m.authorName}
                    </span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: isMine ? '#dbeafe' : '#9ca3af' }}>
                      {formatTime(m.createdAt)}
                      {(isAdmin || isMine) && (
                        <button
                          type="button"
                          onClick={() => handleDeleteMessage(m.id)}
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
              maxLength={300}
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
