import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '@/lib/firebase';
import { useAuth } from '@/contexts/AuthContext';
import {
  fetchPublicBootstrap,
  getCachedPublicBootstrap,
  subscribePublicBootstrap,
  triggerReviewsCacheRefresh,
} from '@/lib/publicBootstrap';
import type { MediaRatingSummary, MediaReviewItem } from '@/types/siltv';

function stableHash36(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function buildMediaReviewKey(mediaType: 'movie' | 'series', itemId: string): string {
  const safeSlug = (itemId || '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 36);
  const hash = stableHash36(`${mediaType}:${itemId}`);
  return `${mediaType}_${safeSlug || 'item'}_${hash}`;
}

export function buildReviewDocId(mediaKey: string, uid: string): string {
  const safeUid = (uid || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
  return `${mediaKey}__${safeUid}`.slice(0, 124);
}

function getReviewTimestampMs(val: unknown): number {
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
    const sec = Number((val as { seconds?: number })?.seconds || 0);
    return sec * 1000;
  }
  return 0;
}

function derivePublicAuthorName(displayName?: string | null, email?: string | null): string {
  const cleanName = (displayName || '').trim();
  if (cleanName && !cleanName.includes('@')) {
    return cleanName.slice(0, 80);
  }
  const emailLocal = (email || '').split('@')[0] || '';
  const sanitized = emailLocal.replace(/[._-]+/g, ' ').trim();
  if (sanitized.length >= 2) {
    return (sanitized.charAt(0).toUpperCase() + sanitized.slice(1)).slice(0, 80);
  }
  return 'Utilizator SilTV';
}

interface SubmitReviewInput {
  mediaType: 'movie' | 'series';
  itemId: string;
  itemTitle: string;
  rating: number;
  comment: string;
}

interface RatingsContextValue {
  reviewsLoading: boolean;
  getRatingSummary: (mediaType: 'movie' | 'series', itemId: string) => MediaRatingSummary | null;
  getReviewsForItem: (mediaType: 'movie' | 'series', itemId: string) => MediaReviewItem[];
  getUserReviewForItem: (
    mediaType: 'movie' | 'series',
    itemId: string,
    uid?: string | null
  ) => MediaReviewItem | null;
  submitReview: (input: SubmitReviewInput) => Promise<void>;
  deleteReview: (reviewId: string) => Promise<void>;
}

const RatingsContext = createContext<RatingsContextValue | undefined>(undefined);

export const RatingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { firebaseUser, account } = useAuth();
  const [allReviews, setAllReviews] = useState<MediaReviewItem[]>(() => {
    const cached = getCachedPublicBootstrap();
    return Array.isArray(cached?.data?.mediaReviews) ? cached.data.mediaReviews : [];
  });
  const [reviewsLoading, setReviewsLoading] = useState<boolean>(
    () => !getCachedPublicBootstrap()?.hydrated
  );

  useEffect(() => {
    let active = true;

    const applyReviews = (rawList: MediaReviewItem[] | undefined) => {
      if (!active || !Array.isArray(rawList)) return;
      const list = rawList
        .filter((data) => data && data.id && data.mediaKey && typeof data.rating === 'number')
        .sort(
          (a, b) =>
            getReviewTimestampMs(b.updatedAt || b.createdAt) -
            getReviewTimestampMs(a.updatedAt || a.createdAt)
        );
      setAllReviews(list);
      setReviewsLoading(false);
    };

    const unsub = subscribePublicBootstrap((envelope) => {
      if (!active) return;
      if (envelope.hydrated || envelope.data.mediaReviews.length > 0) {
        applyReviews(envelope.data.mediaReviews);
      } else {
        setReviewsLoading(false);
      }
    });

    fetchPublicBootstrap()
      .then((envelope) => {
        if (!active) return;
        if (envelope.hydrated || envelope.data.mediaReviews.length > 0) {
          applyReviews(envelope.data.mediaReviews);
        } else {
          setReviewsLoading(false);
        }
      })
      .catch(() => {
        if (active) setReviewsLoading(false);
      });

    return () => {
      active = false;
      unsub();
    };
  }, []);

  const { byMediaKey, summaryByMediaKey } = useMemo(() => {
    const grouped = new Map<string, MediaReviewItem[]>();
    for (const rev of allReviews) {
      const bucket = grouped.get(rev.mediaKey) || [];
      bucket.push(rev);
      grouped.set(rev.mediaKey, bucket);
    }

    const summaries = new Map<string, MediaRatingSummary>();
    grouped.forEach((list, key) => {
      const dist: [number, number, number, number, number] = [0, 0, 0, 0, 0];
      let sum = 0;
      for (const r of list) {
        const clamped = Math.max(1, Math.min(5, Math.round(r.rating)));
        sum += clamped;
        dist[clamped - 1] += 1;
      }
      const count = list.length;
      const average = count > 0 ? Math.round((sum / count) * 10) / 10 : 0;
      summaries.set(key, { average, count, distribution: dist });
    });

    return { byMediaKey: grouped, summaryByMediaKey: summaries };
  }, [allReviews]);

  const getRatingSummary = useCallback(
    (mediaType: 'movie' | 'series', itemId: string): MediaRatingSummary | null => {
      if (!itemId) return null;
      const key = buildMediaReviewKey(mediaType, itemId);
      return summaryByMediaKey.get(key) || null;
    },
    [summaryByMediaKey]
  );

  const getReviewsForItem = useCallback(
    (mediaType: 'movie' | 'series', itemId: string): MediaReviewItem[] => {
      if (!itemId) return [];
      const key = buildMediaReviewKey(mediaType, itemId);
      return byMediaKey.get(key) || [];
    },
    [byMediaKey]
  );

  const getUserReviewForItem = useCallback(
    (
      mediaType: 'movie' | 'series',
      itemId: string,
      uid?: string | null
    ): MediaReviewItem | null => {
      if (!itemId || !uid) return null;
      const key = buildMediaReviewKey(mediaType, itemId);
      const list = byMediaKey.get(key);
      if (!list) return null;
      return list.find((r) => r.uid === uid) || null;
    },
    [byMediaKey]
  );

  const submitReview = useCallback(
    async (input: SubmitReviewInput) => {
      if (!firebaseUser) {
        throw new Error('Trebuie să fii autentificat pentru a posta o recenzie.');
      }
      const cleanRating = Math.max(1, Math.min(5, Math.round(Number(input.rating) || 0)));
      if (cleanRating < 1 || cleanRating > 5) {
        throw new Error('Selectează un rating între 1 și 5 stele.');
      }

      const mediaKey = buildMediaReviewKey(input.mediaType, input.itemId);
      const reviewId = buildReviewDocId(mediaKey, firebaseUser.uid);
      const authorName = derivePublicAuthorName(
        account?.displayName || firebaseUser.displayName,
        firebaseUser.email
      );
      const safeTitle = (input.itemTitle || 'Titlu').trim().slice(0, 200) || 'Titlu';
      const safeItemId = (input.itemId || '').trim().slice(0, 256);
      const safeComment = (input.comment || '').trim().slice(0, 1500);

      const existingReview = allReviews.find((r) => r.id === reviewId);
      const ref = doc(db, 'mediaReviews', reviewId);

      const nowMs = Date.now();
      try {
        if (existingReview) {
          await updateDoc(ref, {
            rating: cleanRating,
            comment: safeComment,
            authorName,
            itemTitle: safeTitle,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            id: reviewId,
            mediaKey,
            mediaType: input.mediaType,
            itemId: safeItemId,
            itemTitle: safeTitle,
            uid: firebaseUser.uid,
            authorName,
            rating: cleanRating,
            comment: safeComment,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        const optimistic: MediaReviewItem = {
          id: reviewId,
          mediaKey,
          mediaType: input.mediaType,
          itemId: safeItemId,
          itemTitle: safeTitle,
          uid: firebaseUser.uid,
          authorName,
          rating: cleanRating,
          comment: safeComment,
          createdAt: existingReview?.createdAt || nowMs,
          updatedAt: nowMs,
        };
        setAllReviews((prev) => {
          const filtered = prev.filter((r) => r.id !== reviewId);
          return [optimistic, ...filtered];
        });
        triggerReviewsCacheRefresh().catch(() => {});
      } catch (err) {
        handleFirestoreError(
          err,
          existingReview ? OperationType.UPDATE : OperationType.CREATE,
          `mediaReviews/${reviewId}`
        );
        throw err;
      }
    },
    [firebaseUser, account, allReviews]
  );

  const deleteReview = useCallback(async (reviewId: string) => {
    if (!reviewId) return;
    try {
      await deleteDoc(doc(db, 'mediaReviews', reviewId));
      setAllReviews((prev) => prev.filter((r) => r.id !== reviewId));
      triggerReviewsCacheRefresh().catch(() => {});
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `mediaReviews/${reviewId}`);
      throw err;
    }
  }, []);

  const value = useMemo<RatingsContextValue>(
    () => ({
      reviewsLoading,
      getRatingSummary,
      getReviewsForItem,
      getUserReviewForItem,
      submitReview,
      deleteReview,
    }),
    [
      reviewsLoading,
      getRatingSummary,
      getReviewsForItem,
      getUserReviewForItem,
      submitReview,
      deleteReview,
    ]
  );

  return <RatingsContext.Provider value={value}>{children}</RatingsContext.Provider>;
};

export function useRatings(): RatingsContextValue {
  const ctx = useContext(RatingsContext);
  if (!ctx) {
    throw new Error('useRatings trebuie utilizat în interiorul RatingsProvider.');
  }
  return ctx;
}
