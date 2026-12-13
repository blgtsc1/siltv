import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, LogIn, MessageSquare, Send, Star, Trash2 } from 'lucide-react';
import { useRatings } from '@/contexts/RatingsContext';
import { useAuth } from '@/contexts/AuthContext';

const STAR_LABELS = ['Slab', 'Acceptabil', 'Bun', 'Foarte bun', 'Excelent'];

function formatReviewDate(val: unknown): string {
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
  return new Date(ms).toLocaleDateString('ro-RO', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function getInitials(name: string): string {
  const parts = (name || 'U').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return (parts[0] || 'U').slice(0, 2).toUpperCase();
}

interface MediaReviewsSectionProps {
  mediaType: 'movie' | 'series';
  itemId: string;
  itemTitle: string;
  isWatched?: boolean;
  sectionId?: string;
}

export const MediaReviewsSection: React.FC<MediaReviewsSectionProps> = ({
  mediaType,
  itemId,
  itemTitle,
  isWatched = false,
  sectionId,
}) => {
  const { firebaseUser, isAdmin } = useAuth();
  const {
    getRatingSummary,
    getReviewsForItem,
    getUserReviewForItem,
    submitReview,
    deleteReview,
  } = useRatings();

  const summary = getRatingSummary(mediaType, itemId);
  const reviews = getReviewsForItem(mediaType, itemId);
  const myReview = getUserReviewForItem(mediaType, itemId, firebaseUser?.uid);

  const [selectedRating, setSelectedRating] = useState<number>(myReview?.rating || 0);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [comment, setComment] = useState<string>(myReview?.comment || '');
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setSelectedRating(myReview?.rating || 0);
    setComment(myReview?.comment || '');
    setFeedback(null);
  }, [itemId, myReview?.id, myReview?.rating, myReview?.comment]);

  const activeStarDisplay = hoverRating || selectedRating;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    if (selectedRating < 1 || selectedRating > 5) {
      setFeedback({ type: 'err', text: 'Alege mai întâi un rating de la 1 la 5 stele.' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      await submitReview({
        mediaType,
        itemId,
        itemTitle,
        rating: selectedRating,
        comment,
      });
      setFeedback({
        type: 'ok',
        text: myReview ? 'Recenzia ta a fost actualizată.' : 'Mulțumim! Recenzia ta a fost publicată.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Nu s-a putut salva recenzia.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (reviewId: string) => {
    setDeletingId(reviewId);
    setFeedback(null);
    try {
      await deleteReview(reviewId);
      if (myReview?.id === reviewId) {
        setSelectedRating(0);
        setComment('');
      }
      setFeedback({ type: 'ok', text: 'Recenzia a fost ștearsă.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Nu s-a putut șterge recenzia.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section
      id={sectionId}
      aria-label="Recenzii și rating-uri comunitate"
      className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-4 sm:p-6 space-y-6 scroll-mt-6"
    >
      {/* Header & Aggregate Rating Summary */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 pb-5 border-b border-white/10">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-[#38BDF8]" />
            <h2 className="text-lg font-semibold text-[#F1F5F9]">Recenzii și rating-uri</h2>
          </div>
          <p className="text-xs text-[#94A3B8]">
            {isWatched
              ? `Ai vizionat acest ${mediaType === 'movie' ? 'film' : 'serial'} · Acordă o notă cu stele și un scurt comentariu.`
              : `Evaluările utilizatorilor pentru acest ${mediaType === 'movie' ? 'film' : 'serial'} sunt salvate în timp real.`}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-5">
          {/* Average Numeric Score */}
          <div className="flex items-center gap-3.5">
            <div className="text-3xl sm:text-4xl font-bold text-[#F1F5F9] tabular-nums leading-none">
              {summary ? summary.average.toFixed(1) : '—'}
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-0.5" aria-label={`Media ${summary ? summary.average : 0} din 5 stele`}>
                {[1, 2, 3, 4, 5].map((star) => {
                  const filled = summary ? summary.average >= star - 0.25 : false;
                  return (
                    <Star
                      key={star}
                      className={`w-4 h-4 ${
                        filled ? 'text-amber-400 fill-amber-400' : 'text-slate-600'
                      }`}
                    />
                  );
                })}
              </div>
              <div className="text-xs text-[#94A3B8] tabular-nums">
                {summary
                  ? `${summary.count} ${summary.count === 1 ? 'evaluare' : 'evaluări'}`
                  : 'Fără evaluări încă'}
              </div>
            </div>
          </div>

          {/* 5-star to 1-star Distribution Bars */}
          {summary && summary.count > 0 && (
            <div className="w-full sm:w-52 space-y-1">
              {[5, 4, 3, 2, 1].map((starNum) => {
                const countForStar = summary.distribution[starNum - 1] || 0;
                const pct = Math.round((countForStar / summary.count) * 100);
                return (
                  <div key={starNum} className="flex items-center gap-2 text-[11px] tabular-nums">
                    <span className="w-4 text-right text-[#94A3B8] font-medium">{starNum}</span>
                    <Star className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />
                    <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-amber-400"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="w-7 text-right text-[#64748B]">{countForStar}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Write / Edit Review Form */}
      {firebaseUser ? (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-sm font-semibold text-[#F1F5F9]">
                {myReview ? 'Editează evaluarea ta' : 'Acordă un rating și lasă o recenzie'}
              </div>
              <div className="flex items-center gap-1.5">
                <div
                  className="flex items-center gap-1"
                  onMouseLeave={() => setHoverRating(0)}
                  role="radiogroup"
                  aria-label="Selectează numărul de stele"
                >
                  {[1, 2, 3, 4, 5].map((star) => {
                    const active = star <= activeStarDisplay;
                    return (
                      <button
                        key={star}
                        type="button"
                        role="radio"
                        aria-checked={selectedRating === star}
                        aria-label={`${star} ${star === 1 ? 'stea' : 'stele'} — ${STAR_LABELS[star - 1]}`}
                        onMouseEnter={() => setHoverRating(star)}
                        onClick={() => setSelectedRating(star)}
                        className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center hover:bg-white/5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8]"
                      >
                        <Star
                          className={`w-6 h-6 transition-transform ${
                            active
                              ? 'text-amber-400 fill-amber-400 scale-105'
                              : 'text-slate-600 hover:text-amber-300'
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
                {activeStarDisplay > 0 && (
                  <span className="text-xs font-medium text-amber-300 tabular-nums">
                    {activeStarDisplay}/5 · {STAR_LABELS[activeStarDisplay - 1]}
                  </span>
                )}
              </div>
            </div>

            {myReview && (
              <button
                type="button"
                disabled={deletingId === myReview.id}
                onClick={() => handleDelete(myReview.id)}
                className="min-h-[38px] px-3 rounded-xl bg-red-500/10 border border-red-500/30 hover:bg-red-500/20 text-red-300 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingId === myReview.id ? 'Se șterge...' : 'Șterge recenzia mea'}</span>
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            <textarea
              rows={3}
              maxLength={1500}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={`Scrie părerea ta despre ${itemTitle} (opțional)...`}
              aria-label="Comentariu recenzie"
              className="w-full p-3.5 rounded-xl bg-[#090C12] border border-white/10 focus:border-[#38BDF8] text-sm text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none resize-y"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-[#64748B] tabular-nums">
                {comment.length} / 1500 caractere
              </span>
              <button
                type="submit"
                disabled={submitting || selectedRating < 1}
                className="min-h-[42px] px-5 rounded-xl bg-[#38BDF8] hover:bg-sky-300 text-[#090C12] text-xs font-bold inline-flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-45 transition-colors"
              >
                {myReview ? <Check className="w-4 h-4" /> : <Send className="w-3.5 h-3.5" />}
                <span>
                  {submitting
                    ? 'Se salvează...'
                    : myReview
                    ? 'Actualizează recenzia'
                    : 'Publică recenzia'}
                </span>
              </button>
            </div>
          </div>

          {feedback && (
            <p
              className={`text-xs font-medium ${
                feedback.type === 'ok' ? 'text-emerald-300' : 'text-red-400'
              }`}
            >
              {feedback.text}
            </p>
          )}
        </form>
      ) : (
        <div className="rounded-xl bg-[#090C12] border border-white/10 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-sm font-medium text-[#F1F5F9]">
              Vrei să evaluezi acest {mediaType === 'movie' ? 'film' : 'serial'}?
            </p>
            <p className="text-xs text-[#94A3B8]">
              Autentifică-te pentru a acorda steluțe și a scrie o recenzie vizibilă comunității.
            </p>
          </div>
          <Link
            to="/auth/login"
            className="min-h-[40px] px-4 rounded-xl bg-[#38BDF8] hover:bg-sky-300 text-[#090C12] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <LogIn className="w-4 h-4" />
            <span>Autentificare</span>
          </Link>
        </div>
      )}

      {/* Community Reviews List */}
      <div className="space-y-3 pt-2 border-t border-white/10">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#F1F5F9] tabular-nums">
            Opinii ale utilizatorilor ({reviews.length})
          </h3>
        </div>

        {reviews.length === 0 ? (
          <p className="text-xs text-[#94A3B8] py-2">
            Nu există încă recenzii pentru „{itemTitle}”. Fii primul care oferă un rating!
          </p>
        ) : (
          <div className="divide-y divide-white/8">
            {reviews.map((rev) => {
              const canDelete = Boolean(
                firebaseUser && (firebaseUser.uid === rev.uid || isAdmin)
              );
              return (
                <article key={rev.id} className="py-3.5 first:pt-1 last:pb-0 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-[#162236] border border-white/10 text-[#38BDF8] text-xs font-bold flex items-center justify-center shrink-0">
                        {getInitials(rev.authorName)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-medium text-[#F1F5F9] truncate">
                            {rev.authorName}
                          </span>
                          <span className="text-[11px] text-[#64748B] tabular-nums">
                            · {formatReviewDate(rev.updatedAt || rev.createdAt)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <div className="flex items-center gap-0.5">
                            {[1, 2, 3, 4, 5].map((s) => (
                              <Star
                                key={s}
                                className={`w-3.5 h-3.5 ${
                                  s <= rev.rating
                                    ? 'text-amber-400 fill-amber-400'
                                    : 'text-slate-700'
                                }`}
                              />
                            ))}
                          </div>
                          <span className="text-[11px] text-amber-300 font-semibold tabular-nums">
                            {rev.rating}/5
                          </span>
                        </div>
                      </div>
                    </div>

                    {canDelete && (
                      <button
                        type="button"
                        disabled={deletingId === rev.id}
                        onClick={() => handleDelete(rev.id)}
                        aria-label={`Șterge recenzia lui ${rev.authorName}`}
                        className="min-w-[34px] min-h-[34px] rounded-lg text-[#64748B] hover:text-red-400 hover:bg-red-500/10 flex items-center justify-center shrink-0 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {rev.comment && (
                    <p className="text-sm text-[#CBD5E1] leading-relaxed pl-10 whitespace-pre-line break-words">
                      {rev.comment}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
