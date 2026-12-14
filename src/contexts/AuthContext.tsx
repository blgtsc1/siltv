import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '@/lib/firebase';
import { DEFAULT_ADMIN_EMAIL, DEFAULT_PREFERENCES } from '@/lib/defaults';
import { useAppConfig } from '@/contexts/AppConfigContext';
import { mediaDb, safeStorage } from '@/lib/indexedDb';
import type { AccessMode, UserAccount, UserPreferences, UserProfile } from '@/types/siltv';

const GUEST_NAME_KEY = 'guest_name';
const GUEST_PROFILES_KEY = 'guest_profiles_v1';

function createGuestDefaultProfile(name: string): UserProfile {
  return {
    id: 'default',
    uid: 'guest',
    name: name || 'Vizitator',
    isKids: false,
    hideAdult: false,
    adultKeywords: ['adult', '18+', 'xxx', 'porn', 'erotic'],
  };
}

async function checkIsAdminUser(user: User): Promise<boolean> {
  const emailLower = (user.email || '').toLowerCase();
  if (DEFAULT_ADMIN_EMAIL && emailLower === DEFAULT_ADMIN_EMAIL) {
    return true;
  }
  try {
    const admSnap = await getDoc(doc(db, 'admins', user.uid));
    if (admSnap.exists()) return true;
  } catch {
    // Ignore permission errors when checking admin marker
  }
  try {
    const userSnap = await getDoc(doc(db, 'users', user.uid));
    if (userSnap.exists()) {
      const data = userSnap.data() as UserAccount;
      if (data.role === 'admin' && data.status === 'approved') return true;
    }
  } catch {
    // Ignore read errors
  }
  return false;
}

interface AuthContextValue {
  firebaseUser: User | null;
  account: UserAccount | null;
  guestName: string | null;
  isGuest: boolean;
  isAdmin: boolean;
  isApproved: boolean;
  isSuspended: boolean;
  isSubscriptionExpired: boolean;
  hasFullAccess: boolean;
  accessMode: AccessMode;
  loading: boolean;
  profiles: UserProfile[];
  activeProfile: UserProfile | null;
  preferences: UserPreferences;
  getIdToken: (forceRefresh?: boolean) => Promise<string | null>;
  refreshStatus: () => Promise<void>;
  enterAsGuest: (name: string) => void;
  signInGoogle: () => Promise<void>;
  signInEmail: (email: string, password: string) => Promise<void>;
  registerEmail: (email: string, password: string, displayName?: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  selectProfile: (profileId: string) => void;
  saveProfile: (profile: Omit<UserProfile, 'uid' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  deleteProfile: (profileId: string) => Promise<void>;
  updatePreferences: (patch: Partial<UserPreferences>) => Promise<void>;
  deleteAccountAndData: () => Promise<void>;
  logClientError: (category: 'playback' | 'network' | 'parser' | 'auth', message: string, context?: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { branding } = useAppConfig();
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [account, setAccount] = useState<UserAccount | null>(null);
  const [isAdminDoc, setIsAdminDoc] = useState(false);
  const [guestName, setGuestName] = useState<string | null>(() => {
    const saved = safeStorage.get<string | null>(GUEST_NAME_KEY, null);
    return typeof saved === 'string' && saved.trim() ? saved.trim().slice(0, 50) : null;
  });
  const [loading, setLoading] = useState(true);
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string>(() =>
    safeStorage.get<string>('active_profile_id', 'default')
  );
  const [preferences, setPreferences] = useState<UserPreferences>(() => ({
    uid: '',
    ...DEFAULT_PREFERENCES,
    theme: branding.defaultTheme || 'dark',
    accentColor: '#38BDF8',
    ...safeStorage.get<Partial<UserPreferences>>('preferences', {}),
  }));

  // Apply user theme & UI scale
  useEffect(() => {
    const root = document.documentElement;
    const prefTheme = preferences.theme || branding.defaultTheme || 'dark';
    const isDark =
      prefTheme === 'dark' ||
      (prefTheme === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);

    root.classList.toggle('dark', isDark);
    root.classList.toggle('ui-large', preferences.uiScale === 'large');
    if (
      preferences.accentColor &&
      preferences.accentColor.toLowerCase() !== '#3b82f6'
    ) {
      root.style.setProperty('--accent', preferences.accentColor);
    }
  }, [preferences.theme, preferences.uiScale, preferences.accentColor, branding.defaultTheme]);

  // Listen to Firebase Auth state — supports both normal users (Google/Email) and Admin accounts
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setFirebaseUser(null);
        setAccount(null);
        setIsAdminDoc(false);
        setLoading(false);
        return;
      }

      setFirebaseUser(user);
      const adminAllowed = await checkIsAdminUser(user);
      setIsAdminDoc(adminAllowed);

      const userRef = doc(db, 'users', user.uid);
      try {
        const existingSnap = await getDoc(userRef);
        if (!existingSnap.exists()) {
          const isPrimaryAdmin =
            Boolean(DEFAULT_ADMIN_EMAIL) &&
            (user.email || '').toLowerCase() === DEFAULT_ADMIN_EMAIL &&
            Boolean(user.emailVerified);
          const initialAccount: UserAccount = {
            uid: user.uid,
            email: user.email || '',
            displayName: user.displayName || (user.email ? user.email.split('@')[0] : 'Utilizator'),
            status: isPrimaryAdmin ? 'approved' : 'pending',
            role: isPrimaryAdmin ? 'admin' : 'user',
            emailVerified: user.emailVerified,
          };
          await setDoc(userRef, {
            ...initialAccount,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          setAccount(initialAccount);
        } else {
          const data = existingSnap.data() as UserAccount;
          setAccount(data);
          if (data.emailVerified !== user.emailVerified) {
            await updateDoc(userRef, {
              emailVerified: user.emailVerified,
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }
        }
      } catch (err) {
        console.warn('Nu s-a putut inițializa profilul utilizatorului:', err);
      }

      setLoading(false);
    });

    return () => unsub();
  }, []);

  // Hydrate guest profiles when no Firebase user is signed in
  useEffect(() => {
    if (firebaseUser) return;
    const effectiveName = guestName || 'Vizitator';
    const saved = safeStorage.get<UserProfile[]>(GUEST_PROFILES_KEY, []);
    if (Array.isArray(saved) && saved.length > 0) {
      const updated = saved.map((p) => (p.id === 'default' ? { ...p, name: effectiveName } : p));
      setProfiles(updated);
    } else {
      const def = createGuestDefaultProfile(effectiveName);
      setProfiles([def]);
    }
  }, [firebaseUser, guestName]);

  // Live listener on users/{uid}, profiles, and preferences for signed-in user
  useEffect(() => {
    if (!firebaseUser) return;
    const userRef = doc(db, 'users', firebaseUser.uid);
    const unsubUser = onSnapshot(
      userRef,
      async (snap) => {
        if (snap.exists()) {
          const data = snap.data() as UserAccount;
          setAccount(data);
          if (data.forceLogoutAt) {
            const tokenRes = await firebaseUser.getIdTokenResult();
            const authTimeMs = Date.parse(tokenRes.authTime);
            if (authTimeMs < Number(data.forceLogoutAt)) {
              await signOut(auth);
            }
          }
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, `users/${firebaseUser.uid}`);
      }
    );

    const unsubProfiles = onSnapshot(
      collection(db, 'users', firebaseUser.uid, 'profiles'),
      async (snap) => {
        const list: UserProfile[] = [];
        snap.forEach((d) => list.push(d.data() as UserProfile));
        if (list.length === 0) {
          const defaultProf: UserProfile = {
            id: 'default',
            uid: firebaseUser.uid,
            name: firebaseUser.displayName || 'Principal',
            isKids: false,
            hideAdult: false,
            adultKeywords: ['adult', '18+', 'xxx', 'porn', 'erotic'],
          };
          setProfiles([defaultProf]);
          setDoc(doc(db, 'users', firebaseUser.uid, 'profiles', 'default'), {
            ...defaultProf,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        } else {
          setProfiles(list);
        }
      },
      () => {}
    );

    const unsubPrefs = onSnapshot(
      doc(db, 'users', firebaseUser.uid, 'preferences', 'main'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as UserPreferences;
          setPreferences((prev) => {
            const merged = { ...prev, ...data };
            if (
              prev.lastChannelId === merged.lastChannelId &&
              prev.proxyMode === merged.proxyMode &&
              prev.theme === merged.theme &&
              prev.uiScale === merged.uiScale &&
              prev.accentColor === merged.accentColor &&
              prev.epgOffsetHours === merged.epgOffsetHours &&
              prev.resumeLastChannel === merged.resumeLastChannel &&
              prev.updatedAt === merged.updatedAt
            ) {
              return prev;
            }
            return merged;
          });
          safeStorage.set('preferences', data);
        }
      },
      () => {}
    );

    return () => {
      unsubUser();
      unsubProfiles();
      unsubPrefs();
    };
  }, [firebaseUser]);

  const isAdmin = Boolean(
    firebaseUser &&
      ((Boolean(DEFAULT_ADMIN_EMAIL) &&
        (firebaseUser.email || '').toLowerCase() === DEFAULT_ADMIN_EMAIL) ||
        isAdminDoc ||
        (account?.role === 'admin' && account?.status === 'approved'))
  );

  const isSuspended = Boolean(
    firebaseUser &&
      !isAdmin &&
      (account?.status === 'blocked' || account?.status === 'rejected')
  );

  const isSubscriptionExpired = Boolean(
    firebaseUser &&
      !isAdmin &&
      account?.status === 'approved' &&
      account?.expiresAt &&
      Number.isFinite(Date.parse(String(account.expiresAt))) &&
      Date.parse(String(account.expiresAt)) < Date.now()
  );

  const hasFullAccess = Boolean(
    isAdmin ||
      (firebaseUser && account?.status === 'approved' && !isSubscriptionExpired)
  );

  const accessMode: AccessMode = useMemo(() => {
    if (isAdmin) return 'admin';
    if (isSuspended) return 'suspended';
    if (hasFullAccess) return 'active';
    if (firebaseUser) return 'registered_preview';
    return 'guest_preview';
  }, [isAdmin, isSuspended, hasFullAccess, firebaseUser]);

  const isGuest = Boolean(!firebaseUser);
  // Visitors & registered users can browse the app and play 20s previews unless suspended
  const isApproved = Boolean(!isSuspended);

  const enterAsGuest = useCallback((rawName: string) => {
    const clean = rawName.trim().slice(0, 50);
    if (!clean) return;
    safeStorage.set(GUEST_NAME_KEY, clean);
    setGuestName(clean);
    const saved = safeStorage.get<UserProfile[]>(GUEST_PROFILES_KEY, []);
    const nextProfiles =
      Array.isArray(saved) && saved.length > 0
        ? saved.map((p) => (p.id === 'default' ? { ...p, name: clean } : p))
        : [createGuestDefaultProfile(clean)];
    safeStorage.set(GUEST_PROFILES_KEY, nextProfiles);
    setProfiles(nextProfiles);
  }, []);

  const getIdToken = useCallback(async (forceRefresh = false) => {
    if (!auth.currentUser) return null;
    try {
      return await auth.currentUser.getIdToken(forceRefresh);
    } catch {
      return await auth.currentUser.getIdToken(true).catch(() => null);
    }
  }, []);

  const refreshStatus = useCallback(async () => {
    if (!auth.currentUser) return;
    await reload(auth.currentUser);
    const snap = await getDoc(doc(db, 'users', auth.currentUser.uid));
    if (snap.exists()) {
      setAccount(snap.data() as UserAccount);
    }
    if (auth.currentUser.emailVerified && account && !account.emailVerified) {
      await updateDoc(doc(db, 'users', auth.currentUser.uid), {
        emailVerified: true,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  }, [account]);

  const signInGoogle = async () => {
    await signInWithPopup(auth, googleProvider);
    safeStorage.remove(GUEST_NAME_KEY);
    setGuestName(null);
  };

  const signInEmail = async (email: string, password: string) => {
    const cleanEmail = email.trim();
    await signInWithEmailAndPassword(auth, cleanEmail, password);
    safeStorage.remove(GUEST_NAME_KEY);
    setGuestName(null);
  };

  const registerEmail = async (email: string, password: string, displayName?: string) => {
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = (displayName || '').trim().slice(0, 80) || cleanEmail.split('@')[0] || 'Utilizator';

    // Validate against server registration policy if available
    try {
      const policyRes = await fetch('/api/auth/check-policy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, isRegister: true }),
      });
      if (!policyRes.ok) {
        const policyData = await policyRes.json().catch(() => ({}));
        if (policyData?.error) {
          throw new Error(policyData.error);
        }
      }
    } catch (err) {
      if (err instanceof Error && err.message && !err.message.includes('fetch')) {
        throw err;
      }
    }

    const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
    if (cleanName) {
      await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
    }

    const isPrimaryAdmin = Boolean(DEFAULT_ADMIN_EMAIL) && cleanEmail === DEFAULT_ADMIN_EMAIL;
    await setDoc(
      doc(db, 'users', cred.user.uid),
      {
        uid: cred.user.uid,
        email: cleanEmail,
        displayName: cleanName,
        status: isPrimaryAdmin ? 'approved' : 'pending',
        role: isPrimaryAdmin ? 'admin' : 'user',
        emailVerified: cred.user.emailVerified,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    sendEmailVerification(cred.user).catch(() => {});
    safeStorage.remove(GUEST_NAME_KEY);
    setGuestName(null);
  };

  const resendVerification = async () => {
    if (auth.currentUser) {
      await sendEmailVerification(auth.currentUser);
    }
  };

  const resetPassword = async (email: string) => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) throw new Error('Introdu adresa de email.');
    let firebaseSent = false;
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      firebaseSent = true;
    } catch (err) {
      // Continue to backend SMTP notification if Firebase returns user-not-found (avoid enumeration)
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/invalid-email') {
        throw new Error('Adresa de email introdusă nu este validă.');
      }
    }

    // Trigger backend messaging service via mail.siltv.eu:465
    try {
      const res = await fetch('/api/auth/request-password-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });
      if (!res.ok && !firebaseSent) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Nu s-a putut trimite cererea de resetare a parolei.');
      }
    } catch (err) {
      if (!firebaseSent) throw err;
    }
  };

  const logout = async () => {
    safeStorage.remove(GUEST_NAME_KEY);
    setGuestName(null);
    if (auth.currentUser) {
      await signOut(auth);
    }
  };

  const selectProfile = (profileId: string) => {
    setActiveProfileId(profileId);
    safeStorage.set('active_profile_id', profileId);
  };

  const saveProfile = async (profile: Omit<UserProfile, 'uid' | 'createdAt' | 'updatedAt'>) => {
    if (!firebaseUser) {
      const full: UserProfile = { ...profile, uid: 'guest' };
      setProfiles((prev) => {
        const next = [...prev.filter((p) => p.id !== profile.id), full];
        safeStorage.set(GUEST_PROFILES_KEY, next);
        return next;
      });
      return;
    }
    const ref = doc(db, 'users', firebaseUser.uid, 'profiles', profile.id);
    const existing = await getDoc(ref);
    try {
      await setDoc(
        ref,
        {
          ...profile,
          uid: firebaseUser.uid,
          createdAt: existing.exists() ? existing.data().createdAt : serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${firebaseUser.uid}/profiles/${profile.id}`);
    }
  };

  const deleteProfile = async (profileId: string) => {
    if (profileId === 'default') return;
    if (!firebaseUser) {
      setProfiles((prev) => {
        const next = prev.filter((p) => p.id !== profileId);
        safeStorage.set(GUEST_PROFILES_KEY, next);
        return next;
      });
      if (activeProfileId === profileId) selectProfile('default');
      return;
    }
    await deleteDoc(doc(db, 'users', firebaseUser.uid, 'profiles', profileId));
    if (activeProfileId === profileId) selectProfile('default');
  };

  const updatePreferences = async (patch: Partial<UserPreferences>) => {
    const next: UserPreferences = {
      ...preferences,
      ...patch,
      uid: firebaseUser?.uid || preferences.uid || 'local',
      updatedAt: Date.now(),
    };
    setPreferences(next);
    safeStorage.set('preferences', next);
    if (firebaseUser) {
      try {
        await setDoc(doc(db, 'users', firebaseUser.uid, 'preferences', 'main'), next, { merge: true });
      } catch {
        // Non-blocking sync error
      }
    }
  };

  const deleteAccountAndData = async () => {
    if (!firebaseUser) {
      await mediaDb.clearAll();
      safeStorage.clearAll();
      setGuestName(null);
      setProfiles([]);
      return;
    }
    const uid = firebaseUser.uid;
    for (const sub of ['profiles', 'sources', 'favorites', 'watchProgress', 'preferences']) {
      const snap = await getDocs(collection(db, 'users', uid, sub));
      for (const d of snap.docs) {
        await deleteDoc(d.ref).catch(() => {});
      }
    }
    await deleteDoc(doc(db, 'users', uid)).catch(() => {});
    await mediaDb.clearAll();
    safeStorage.clearAll();
    await deleteUser(firebaseUser);
  };

  const logClientError = useCallback(
    async (category: 'playback' | 'network' | 'parser' | 'auth', message: string, context?: string) => {
      if (!firebaseUser) return;
      const errId = `err_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      try {
        await setDoc(doc(db, 'clientErrors', errId), {
          id: errId,
          uid: firebaseUser.uid,
          category,
          message: message.slice(0, 490),
          context: context ? context.slice(0, 490) : '',
          createdAt: serverTimestamp(),
        });
      } catch {
        // Silently ignore telemetry write failure
      }
    },
    [firebaseUser]
  );

  const activeProfile = profiles.find((p) => p.id === activeProfileId) || profiles[0] || null;

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        account,
        guestName,
        isGuest,
        isAdmin,
        isApproved,
        isSuspended,
        isSubscriptionExpired,
        hasFullAccess,
        accessMode,
        loading,
        profiles,
        activeProfile,
        preferences,
        getIdToken,
        refreshStatus,
        enterAsGuest,
        signInGoogle,
        signInEmail,
        registerEmail,
        resendVerification,
        resetPassword,
        logout,
        selectProfile,
        saveProfile,
        deleteProfile,
        updatePreferences,
        deleteAccountAndData,
        logClientError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth trebuie folosit în interiorul AuthProvider.');
  return ctx;
}
