import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Ban,
  Bookmark,
  BookmarkCheck,
  Captions,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  CreditCard,
  Download,
  Edit3,
  ExternalLink,
  Film,
  Globe,
  Link2,
  Lock,
  LogIn,
  MessageSquare,
  Phone,
  Play,
  Plus,
  Search,
  Send,
  Sparkles,
  Star,
  Trash2,
  Tv,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { Header } from '@/components/Header';
import { VideoPlayer } from '@/components/VideoPlayer';
import { PaymentGateModal } from '@/components/PaymentGateModal';
import {
  buildCleanMoviesM3u,
  copyTextReliable,
  MoviesM3uExportModal,
} from '@/components/MoviesM3uExportModal';
import { useMedia, type MovieFormInput } from '@/contexts/MediaContext';
import { useRatings } from '@/contexts/RatingsContext';
import { useAuth } from '@/contexts/AuthContext';
import { useAppConfig } from '@/contexts/AppConfigContext';
import { MediaReviewsSection } from '@/components/MediaReviewsSection';
import { xtreamGetVodInfo } from '@/lib/xtream';
import {
  detectWebMoviePlayback,
  isValidHttpUrl,
  normalizeTrailerHref,
} from '@/lib/webMovieHelper';
import { reportAnalyticsEvent } from '@/lib/analyticsReporter';
import { preserveScrollPosition } from '@/lib/scrollPreserve';
import { isCartoonCategory, ONLINE_MOVIE_CATEGORY_PRESETS } from '@/lib/vodCatalog';
import { fetchSilTvTmdbMetadata } from '@/lib/tmdbClient';
import type { MovieItem, WatchlistStatus } from '@/types/siltv';

const MOVIE_CATEGORY_PRESETS = ONLINE_MOVIE_CATEGORY_PRESETS;

const EMPTY_FORM = {
  title: '',
  url: '',
  group: 'Filme Online',
  poster: '',
  year: '',
  rating: '',
  duration: '',
  genre: '',
  plot: '',
  cast: '',
  director: '',
  trailerUrl: '',
  subtitleUrl: '',
};

interface WebEmbedPlayerProps {
  movie: MovieItem;
  embedUrl: string;
  providerLabel: string;
  onSwitchToDirect: () => void;
}

const WebEmbedMoviePlayer: React.FC<WebEmbedPlayerProps> = ({
  movie,
  embedUrl,
  providerLabel,
  onSwitchToDirect,
}) => {
  const { firebaseUser, guestName, accessMode, hasFullAccess, isSuspended, getIdToken } = useAuth();
  const { paymentsConfig } = useAppConfig();
  const previewLimit = Math.max(5, Math.min(300, Number(paymentsConfig.previewSeconds || 20)));
  const isPreviewLimited =
    !hasFullAccess &&
    !isSuspended &&
    (accessMode === 'guest_preview' || accessMode === 'registered_preview');

  const [introLogoPhase, setIntroLogoPhase] = useState<'visible' | 'fading' | 'hidden'>('visible');
  const [previewRemaining, setPreviewRemaining] = useState<number>(previewLimit);
  const [previewExpired, setPreviewExpired] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);

  // Reset 20s timer and show SilviuTv 5-second intro logo overlay when opening a web movie
  useEffect(() => {
    setPreviewRemaining(previewLimit);
    setPreviewExpired(false);
    setIntroLogoPhase('visible');
    const fadeTimer = window.setTimeout(() => setIntroLogoPhase('fading'), 700);
    const hideTimer = window.setTimeout(() => setIntroLogoPhase('hidden'), 1000);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, [embedUrl, movie.id, previewLimit]);

  useEffect(() => {
    if (hasFullAccess) {
      setPreviewExpired(false);
      setPaymentModalOpen(false);
    }
  }, [hasFullAccess]);

  useEffect(() => {
    if (!isPreviewLimited || previewExpired || isSuspended) return;
    const timer = window.setInterval(() => {
      setPreviewRemaining((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          setPreviewExpired(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isPreviewLimited, previewExpired, isSuspended, movie.id, embedUrl]);

  // Analytics watch heartbeat for web-embedded movies
  useEffect(() => {
    if (isSuspended || previewExpired) return;
    let cancelled = false;
    const ping = async (playing: boolean, keepalive = false) => {
      const token = firebaseUser ? await getIdToken() : null;
      if (cancelled && !keepalive) return;
      await reportAnalyticsEvent({
        path: window.location.pathname || '/movies',
        guestName,
        token,
        isHeartbeat: true,
        keepalive,
        watching: {
          title: movie.title,
          mediaType: 'movie',
          channelId: movie.id,
          group: movie.group || 'Filme',
          playing,
        },
      });
    };
    ping(true);
    const id = window.setInterval(() => ping(true), 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      ping(false, true);
    };
  }, [movie.id, movie.title, movie.group, firebaseUser, guestName, getIdToken, isSuspended, previewExpired]);

  return (
    <div className="space-y-2">
      <div className="relative w-full aspect-video bg-black rounded-2xl overflow-hidden border border-[var(--border-subtle)]">
        {!isSuspended && !previewExpired && (
          <iframe
            src={embedUrl}
            title={movie.title}
            className="w-full h-full border-0"
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        )}

        {isPreviewLimited && !previewExpired && !isSuspended && (
          <div className="absolute top-3 right-3 z-30 flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#090C12]/85 backdrop-blur-md border border-[#38BDF8]/40 text-xs text-white shadow-lg">
            <Clock className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
            <span className="tabular-nums font-semibold">Test gratuit: {previewRemaining}s</span>
            {accessMode === 'guest_preview' ? (
              <Link
                to="/auth/register"
                className="ml-1 px-2 py-0.5 rounded-md bg-[#38BDF8] text-[#090C12] font-bold"
              >
                Cont nou
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => setPaymentModalOpen(true)}
                className="ml-1 px-2 py-0.5 rounded-md bg-[#38BDF8] text-[#090C12] font-bold"
              >
                Activează
              </button>
            )}
          </div>
        )}

        {isSuspended && (
          <div className="absolute inset-0 z-40 bg-[#090C12]/95 flex items-center justify-center p-5 text-center">
            <div className="max-w-md space-y-3">
              <Ban className="w-8 h-8 text-red-400 mx-auto" />
              <h3 className="text-lg font-bold text-white">Cont suspendat</h3>
              <p className="text-xs sm:text-sm text-slate-300">
                Accesul la redare este suspendat de administrator. Contactează echipa SilTV pentru reactivare.
              </p>
              <Link
                to="/contact"
                className="min-h-[44px] px-5 rounded-xl bg-[#38BDF8] text-[#090C12] text-sm font-bold inline-flex items-center gap-2"
              >
                <Phone className="w-4 h-4" /> Contact suport
              </Link>
            </div>
          </div>
        )}

        {!isSuspended && previewExpired && (
          <div className="absolute inset-0 z-40 bg-[#090C12]/95 flex items-center justify-center p-5 text-center">
            <div className="max-w-md space-y-3.5">
              <div className="w-12 h-12 rounded-2xl bg-[#38BDF8]/15 border border-[#38BDF8]/35 text-[#38BDF8] flex items-center justify-center mx-auto">
                {accessMode === 'guest_preview' ? (
                  <Lock className="w-6 h-6" />
                ) : (
                  <CreditCard className="w-6 h-6" />
                )}
              </div>
              <h3 className="text-lg font-bold text-white">
                Testul de {previewLimit} secunde s-a încheiat
              </h3>
              {accessMode === 'guest_preview' ? (
                <>
                  <p className="text-xs sm:text-sm text-slate-300">
                    Creează un cont cu Google (Gmail) sau cu Email și Parolă pentru a continua.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2.5">
                    <Link
                      to="/auth/register"
                      className="min-h-[44px] px-5 rounded-xl bg-[#38BDF8] text-[#090C12] text-sm font-bold inline-flex items-center gap-2"
                    >
                      <UserPlus className="w-4 h-4" /> Înregistrează-te
                    </Link>
                    <Link
                      to="/auth/login"
                      className="min-h-[44px] px-4 rounded-xl bg-white/10 border border-white/15 text-white text-sm font-medium inline-flex items-center"
                    >
                      Autentificare
                    </Link>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-xs sm:text-sm text-slate-300">
                    Activează contul alegând o metodă de plată (Stripe, PayPal etc.) pentru vizionare nelimitată.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setPaymentModalOpen(true)}
                      className="min-h-[44px] px-5 rounded-xl bg-[#38BDF8] text-[#090C12] text-sm font-bold inline-flex items-center gap-2"
                    >
                      <CreditCard className="w-4 h-4" /> Plătește și activează
                    </button>
                    <Link
                      to="/plans"
                      className="min-h-[44px] px-4 rounded-xl bg-white/10 border border-white/15 text-white text-sm font-medium inline-flex items-center"
                    >
                      Vezi metodele de plată
                    </Link>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {!isSuspended && !previewExpired && introLogoPhase !== 'hidden' && (
          <div
            aria-hidden="true"
            className={`absolute inset-0 z-20 flex items-center justify-center pointer-events-none transition-all duration-300 ease-out ${
              introLogoPhase === 'visible' ? 'opacity-100 scale-100' : 'opacity-0 scale-95'
            }`}
          >
            <div className="px-3.5 py-1.5 sm:px-4 sm:py-2 rounded-xl bg-[#0B0F17]/80 backdrop-blur-md border border-white/15 shadow-[0_8px_24px_rgba(0,0,0,0.55)] flex flex-col items-center gap-1">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[var(--accent)] shadow-[0_0_8px_var(--accent)]" />
                <span className="text-sm sm:text-base font-bold tracking-[0.18em] text-white drop-shadow-[0_2px_8px_rgba(59,130,246,0.5)] pl-[0.18em]">
                  SilviuTv
                </span>
              </div>
              <div className="h-[1.5px] w-12 sm:w-16 rounded-full bg-gradient-to-r from-transparent via-[var(--accent)] to-transparent opacity-90" />
            </div>
          </div>
        )}
      </div>
      <PaymentGateModal open={paymentModalOpen} onClose={() => setPaymentModalOpen(false)} />

      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[var(--text-secondary)]">
        <span className="inline-flex items-center gap-1.5">
          <Globe className="w-3.5 h-3.5 text-[var(--accent)]" />
          Mod redare: <strong className="text-[var(--text-primary)]">{providerLabel}</strong>
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onSwitchToDirect}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[var(--text-primary)]"
          >
            <Tv className="w-3.5 h-3.5" />
            Încearcă în Player Video
          </button>
          <a
            href={movie.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[var(--text-primary)]"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Deschide linkul
          </a>
        </div>
      </div>
    </div>
  );
};

export const MoviesPage: React.FC = () => {
  const { movieId } = useParams<{ movieId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const {
    sources,
    movies,
    watchProgress,
    isFavorite,
    toggleFavorite,
    isInWatchlist,
    getWatchlistItem,
    toggleWatchlist,
    updateWatchlistProgress,
    saveWatchProgress,
    saveMovie,
    deleteMovie,
  } = useMedia();
  const { getRatingSummary, getUserReviewForItem, submitReview, deleteReview } = useRatings();
  const { firebaseUser, isAdmin, getIdToken } = useAuth();

  const [selectedCat, setSelectedCat] = useState('Toate');
  const [onlyWatched, setOnlyWatched] = useState(false);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'rating' | 'az' | 'year'>('recent');
  const [playingMovie, setPlayingMovie] = useState<MovieItem | null>(null);
  const [playbackModeOverride, setPlaybackModeOverride] = useState<'direct' | 'embed' | null>(null);
  const [detailedMeta, setDetailedMeta] = useState<Partial<MovieItem>>({});

  // Quick review modal state (for rating & commenting directly from MoviesPage grid or after watching)
  const [reviewModalMovie, setReviewModalMovie] = useState<MovieItem | null>(null);
  const [reviewStars, setReviewStars] = useState<number>(0);
  const [reviewHoverStars, setReviewHoverStars] = useState<number>(0);
  const [reviewComment, setReviewComment] = useState<string>('');
  const [savingReview, setSavingReview] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  // Add / Edit movie modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMovie, setEditingMovie] = useState<MovieItem | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [showOptionalFields, setShowOptionalFields] = useState(false);
  const [savingForm, setSavingForm] = useState(false);
  const [subUploading, setSubUploading] = useState(false);
  const [fetchingTmdb, setFetchingTmdb] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleFetchTmdb = async () => {
    const q = form.title.trim();
    if (!q) {
      setFormError('Introdu titlul filmului sau un ID/link TMDB.');
      return;
    }
    setFormError(null);
    setFetchingTmdb(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Autentificare admin necesară pentru TMDB.');
      const isIdOrUrl = /^\d+$/.test(q) || /themoviedb\.org\//i.test(q);
      const data = await fetchSilTvTmdbMetadata(
        token,
        isIdOrUrl ? { input: q } : { query: q, year: form.year.trim() }
      );
      setForm((prev) => ({
        ...prev,
        title: isIdOrUrl && data.title ? data.title : prev.title || data.title,
        poster: data.poster || prev.poster,
        year: data.year || prev.year,
        rating: data.rating || prev.rating,
        duration: data.duration || prev.duration,
        genre: data.genre || prev.genre,
        plot: data.plot || prev.plot,
        cast: data.cast || prev.cast,
        director: data.director || prev.director,
        trailerUrl: data.trailerUrl || prev.trailerUrl,
      }));
      setShowOptionalFields(true);
      showToast(`TMDB completat: ${data.title || q}${data.rating ? ` (★ ${data.rating})` : ''}`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Nu s-au putut prelua date din TMDB.');
    } finally {
      setFetchingTmdb(false);
    }
  };

  // Inline delete confirmation, M3U export modal & toast state
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [exportM3uOpen, setExportM3uOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 4000);
  };

  const selectedMovie = movieId
    ? movies.find((m) => m.id === decodeURIComponent(movieId)) || null
    : null;
  const selectedMovieId = selectedMovie?.id || '';
  const selectedMovieRef = useRef(selectedMovie);
  selectedMovieRef.current = selectedMovie;
  const sourcesRef = useRef(sources);
  sourcesRef.current = sources;

  const canModifyMovie = (m: MovieItem) => isAdmin || m.sourceId !== 'default_admin';

  const autoplayParam = searchParams.get('autoplay') === '1';

  useEffect(() => {
    const movie = selectedMovieRef.current;
    setPlayingMovie(autoplayParam && movie ? movie : null);
    setPlaybackModeOverride(null);
    setConfirmDeleteId(null);
    setDetailedMeta({});
    if (!movie?.streamId) return;
    const src = sourcesRef.current.find((s) => s.id === movie.sourceId);
    if (!src || src.type !== 'xtream' || !src.xtreamServer || !src.xtreamUser || !src.xtreamPass) return;

    (async () => {
      try {
        const token = await getIdToken();
        const info = await xtreamGetVodInfo(
          { server: src.xtreamServer!, username: src.xtreamUser!, password: src.xtreamPass! },
          movie.streamId!,
          token
        );
        setDetailedMeta(info);
      } catch {
        // Optional metadata
      }
    })();
  }, [selectedMovieId, getIdToken, autoplayParam]);

  const handleMovieProgress = useCallback(
    (pos: number, dur: number) => {
      const m = playingMovie;
      if (!m) return;
      saveWatchProgress({
        mediaType: 'movie',
        itemId: m.id,
        title: m.title,
        subtitle: detailedMeta.year || m.year || detailedMeta.group || m.group,
        poster: m.poster,
        url: m.url,
        position: pos,
        duration: dur,
        completed: dur > 0 && pos / dur > 0.92,
      });
    },
    [playingMovie, detailedMeta.year, detailedMeta.group, saveWatchProgress]
  );

  // Keep playingMovie synchronized if the movie was edited while playing
  useEffect(() => {
    if (playingMovie && selectedMovie && playingMovie.id === selectedMovie.id) {
      if (
        playingMovie.url !== selectedMovie.url ||
        playingMovie.title !== selectedMovie.title ||
        playingMovie.poster !== selectedMovie.poster
      ) {
        setPlayingMovie(selectedMovie);
      }
    }
  }, [selectedMovie, playingMovie]);

  const onlineMovies = useMemo(
    () => movies.filter((m) => !isCartoonCategory(m.group)),
    [movies]
  );

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of onlineMovies) {
      counts.set(m.group, (counts.get(m.group) || 0) + 1);
    }
    const sorted = Array.from(counts.keys()).sort((a, b) => a.localeCompare(b, 'ro'));
    return {
      list: ['Toate', ...sorted],
      counts,
    };
  }, [onlineMovies]);

  const watchedMovieIds = useMemo(() => {
    const onlineIds = new Set(onlineMovies.map((m) => m.id));
    const ids = new Set<string>();
    for (const wp of watchProgress) {
      if (wp.mediaType === 'movie' && onlineIds.has(wp.itemId) && (wp.completed || wp.position > 10)) {
        ids.add(wp.itemId);
      }
    }
    return ids;
  }, [watchProgress, onlineMovies]);

  const _openQuickReviewModal = (movie: MovieItem) => {
    const existing = getUserReviewForItem('movie', movie.id, firebaseUser?.uid);
    setReviewModalMovie(movie);
    setReviewStars(existing?.rating || 0);
    setReviewHoverStars(0);
    setReviewComment(existing?.comment || '');
    setReviewError(null);
  };

  const handleQuickReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewModalMovie || !firebaseUser) return;
    if (reviewStars < 1 || reviewStars > 5) {
      setReviewError('Alege o notă între 1 și 5 stele.');
      return;
    }
    setSavingReview(true);
    setReviewError(null);
    try {
      const hadExisting = Boolean(
        getUserReviewForItem('movie', reviewModalMovie.id, firebaseUser.uid)
      );
      await submitReview({
        mediaType: 'movie',
        itemId: reviewModalMovie.id,
        itemTitle: reviewModalMovie.title,
        rating: reviewStars,
        comment: reviewComment,
      });
      showToast(
        hadExisting
          ? `Recenzia ta pentru „${reviewModalMovie.title}” a fost actualizată.`
          : `Recenzia ta (${reviewStars}/5 ★) pentru „${reviewModalMovie.title}” a fost publicată.`
      );
      setReviewModalMovie(null);
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Nu s-a putut salva recenzia.');
    } finally {
      setSavingReview(false);
    }
  };

  const handleQuickReviewDelete = async () => {
    if (!reviewModalMovie || !firebaseUser) return;
    const existing = getUserReviewForItem('movie', reviewModalMovie.id, firebaseUser.uid);
    if (!existing) return;
    setSavingReview(true);
    setReviewError(null);
    try {
      await deleteReview(existing.id);
      showToast(`Recenzia ta pentru „${reviewModalMovie.title}” a fost ștearsă.`);
      setReviewModalMovie(null);
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Nu s-a putut șterge recenzia.');
    } finally {
      setSavingReview(false);
    }
  };

  const filteredMovies = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = onlineMovies.filter((m) => {
      if (onlyWatched && !watchedMovieIds.has(m.id)) return false;
      if (selectedCat !== 'Toate' && m.group !== selectedCat) return false;
      if (
        q &&
        !m.title.toLowerCase().includes(q) &&
        !(m.group || '').toLowerCase().includes(q) &&
        !(m.genre || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'az') return a.title.localeCompare(b.title, 'ro');
      if (sortBy === 'rating') {
        const scoreA = getRatingSummary('movie', a.id)?.average
          ? (getRatingSummary('movie', a.id)!.average * 2)
          : Number(a.rating || 0);
        const scoreB = getRatingSummary('movie', b.id)?.average
          ? (getRatingSummary('movie', b.id)!.average * 2)
          : Number(b.rating || 0);
        return scoreB - scoreA;
      }
      if (sortBy === 'year') return Number(b.year || 0) - Number(a.year || 0);
      return (b.addedAt || 0) - (a.addedAt || 0);
    });
  }, [onlineMovies, onlyWatched, watchedMovieIds, selectedCat, search, sortBy, getRatingSummary]);

  const openAddModal = () => {
    setEditingMovie(null);
    setForm({
      ...EMPTY_FORM,
      group: selectedCat !== 'Toate' ? selectedCat : 'Filme Online',
    });
    setShowOptionalFields(false);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (movie: MovieItem) => {
    setEditingMovie(movie);
    setForm({
      title: movie.title || '',
      url: movie.url || '',
      group: movie.group || 'Filme Online',
      poster: movie.poster || '',
      year: movie.year || '',
      rating: movie.rating || '',
      duration: movie.duration || '',
      genre: movie.genre || '',
      plot: movie.plot || '',
      cast: movie.cast || '',
      director: movie.director || '',
      trailerUrl: movie.trailerUrl || '',
      subtitleUrl: movie.subtitleUrl || '',
    });
    if (!movie.subtitleUrl) {
      fetch(
        `/api/subtitles/lookup?movieId=${encodeURIComponent(movie.id)}&url=${encodeURIComponent(movie.url || '')}`
      )
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.url) {
            setForm((prev) => (prev.subtitleUrl ? prev : { ...prev, subtitleUrl: d.url }));
          }
        })
        .catch(() => {});
    }
    setShowOptionalFields(
      Boolean(
        movie.year ||
          movie.rating ||
          movie.duration ||
          movie.genre ||
          movie.plot ||
          movie.cast ||
          movie.director ||
          movie.trailerUrl
      )
    );
    setFormError(null);
    setModalOpen(true);
  };

  const handleModalSubtitleFile = async (file: File) => {
    setSubUploading(true);
    setFormError(null);
    try {
      const buf = await file.arrayBuffer();
      let text = new TextDecoder('utf-8').decode(buf);
      if (text.includes('\uFFFD')) {
        text = new TextDecoder('windows-1250').decode(buf);
      }
      const token = await getIdToken();
      const res = await fetch('/api/subtitles/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ filename: file.name, content: text }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) throw new Error(data.error || 'Eroare la încărcarea subtitrării.');
      setForm((prev) => ({ ...prev, subtitleUrl: data.url }));
      showToast('Subtitrarea a fost încărcată (.vtt). Apasă Salvează.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Nu s-a putut încărca subtitrarea.');
    } finally {
      setSubUploading(false);
    }
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!form.title.trim()) {
      setFormError('Introdu titlul filmului.');
      return;
    }
    if (!isValidHttpUrl(form.url)) {
      setFormError('Introdu un link valid care începe cu http:// sau https://.');
      return;
    }
    if (form.poster.trim() && !isValidHttpUrl(form.poster)) {
      setFormError('Linkul pentru poster trebuie să înceapă cu http:// sau https://.');
      return;
    }

    setSavingForm(true);
    try {
      const payload: MovieFormInput = {
        id: editingMovie?.id,
        sourceId: editingMovie?.sourceId,
        title: form.title,
        url: form.url,
        group: form.group || 'Filme Online',
        poster: form.poster,
        year: form.year,
        rating: form.rating,
        duration: form.duration,
        genre: form.genre,
        plot: form.plot,
        cast: form.cast,
        director: form.director,
        trailerUrl: form.trailerUrl,
        subtitleUrl: form.subtitleUrl,
      };
      const saved = await saveMovie(payload);
      setModalOpen(false);
      setEditingMovie(null);
      showToast(
        editingMovie
          ? `Filmul „${saved.title}” a fost actualizat.`
          : isAdmin
          ? `Filmul „${saved.title}” a fost adăugat și este vizibil pentru toți utilizatorii.`
          : `Filmul „${saved.title}” a fost adăugat în lista ta.`
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Nu s-a putut salva filmul.');
    } finally {
      setSavingForm(false);
    }
  };

  const handleDeleteMovie = async (movie: MovieItem) => {
    const isDetailView = selectedMovie?.id === movie.id;
    const restoreScroll = isDetailView ? null : preserveScrollPosition();
    setDeletingId(movie.id);
    try {
      await deleteMovie(movie);
      setConfirmDeleteId(null);
      showToast(
        isAdmin && movie.sourceId === 'default_admin'
          ? `Filmul „${movie.title}” a fost șters definitiv.`
          : `Filmul „${movie.title}” a fost șters din listă.`
      );
      if (isDetailView) {
        navigate('/movies');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Nu s-a putut șterge filmul.');
    } finally {
      setDeletingId(null);
      restoreScroll?.();
    }
  };

  const detectedFormPlayback = form.url.trim() ? detectWebMoviePlayback(form.url) : null;

  const movieModal = modalOpen ? (
    <div
      className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !savingForm) setModalOpen(false);
      }}
    >
      <div className="w-full sm:max-w-xl max-h-[92dvh] overflow-y-auto bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-t-2xl sm:rounded-2xl p-5 sm:p-6 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[var(--accent)]/15 text-[var(--accent)] flex items-center justify-center shrink-0">
              <Link2 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-semibold">
                {editingMovie ? 'Editează filmul' : 'Adaugă film de pe net'}
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                {isAdmin
                  ? 'Salvat global în aplicație (vizibil pe telefon și laptop pentru toți).'
                  : 'Salvat în lista ta locală pe acest dispozitiv.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={savingForm}
            onClick={() => setModalOpen(false)}
            aria-label="Închide"
            className="w-9 h-9 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {formError && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/35 text-xs text-red-300">
            {formError}
          </div>
        )}

        <form onSubmit={handleSaveForm} className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Titlu film *
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                required
                maxLength={200}
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Ex: Avatar 2, Inception sau ID TMDB..."
                className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-sm focus:outline-none focus:border-[var(--accent)]"
              />
              {isAdmin && (
                <button
                  type="button"
                  disabled={fetchingTmdb || !form.title.trim()}
                  onClick={handleFetchTmdb}
                  title="Completează automat coperta, nota IMDb, descrierea RO și trailerul din TMDB"
                  className="h-11 px-3.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                >
                  <Sparkles className={`w-3.5 h-3.5 ${fetchingTmdb ? 'animate-spin' : ''}`} />
                  <span>{fetchingTmdb ? 'Caut...' : 'TMDB'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Link film de pe net *
            </label>
            <input
              type="url"
              required
              maxLength={2000}
              value={form.url}
              onChange={(e) => setForm({ ...form, url: e.target.value })}
              placeholder="https://... (.mp4, .m3u8, YouTube, Vimeo, Google Drive, Embed)"
              className="w-full h-11 px-3.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-sm focus:outline-none focus:border-[var(--accent)]"
            />
            {detectedFormPlayback && isValidHttpUrl(form.url) && (
              <div className="flex items-center gap-1.5 text-[11px] text-emerald-400">
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Detectat automat: <strong>{detectedFormPlayback.providerLabel}</strong> (
                  {detectedFormPlayback.mode === 'embed' ? 'Player Web' : 'Player Video direct'})
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Categorie
              </label>
              <input
                type="text"
                list="movie-category-presets"
                maxLength={120}
                value={form.group}
                onChange={(e) => setForm({ ...form, group: e.target.value })}
                placeholder="Filme Online, Acțiune, Comedie..."
                className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-sm"
              />
              <datalist id="movie-category-presets">
                {MOVIE_CATEGORY_PRESETS.map((cat) => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Link poster / copertă (opțional)
              </label>
              <input
                type="url"
                maxLength={2000}
                value={form.poster}
                onChange={(e) => setForm({ ...form, poster: e.target.value })}
                placeholder="https://.../poster.jpg"
                className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-sm"
              />
            </div>
          </div>

          {form.poster.trim() && isValidHttpUrl(form.poster) && (
            <div className="flex items-center gap-3 p-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
              <img
                src={form.poster.trim()}
                alt="Previzualizare poster"
                referrerPolicy="strict-origin-when-cross-origin"
                className="w-12 h-16 rounded-lg object-cover bg-black/40 shrink-0"
              />
              <div className="text-xs text-[var(--text-secondary)]">
                Previzualizare copertă pentru <strong className="text-[var(--text-primary)]">{form.title || 'film'}</strong>
              </div>
            </div>
          )}

          {/* Subtitle URL & Upload */}
          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
              <Captions className="w-3.5 h-3.5" />
              Subtitrare (.srt / .vtt — opțional)
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                maxLength={1000}
                value={form.subtitleUrl}
                onChange={(e) => setForm({ ...form, subtitleUrl: e.target.value })}
                placeholder="URL subtitrare (.vtt / .srt) sau încarcă fișierul"
                className="flex-1 h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
              />
              {isAdmin && (
                <label className="h-10 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{subUploading ? 'Se încarcă...' : 'Încarcă .srt / .vtt'}</span>
                  <input
                    type="file"
                    accept=".srt,.vtt,text/vtt,application/x-subrip"
                    className="hidden"
                    disabled={subUploading}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleModalSubtitleFile(f);
                      e.target.value = '';
                    }}
                  />
                </label>
              )}
              {form.subtitleUrl && (
                <button
                  type="button"
                  onClick={() => setForm({ ...form, subtitleUrl: '' })}
                  className="h-10 px-2.5 rounded-xl bg-red-500/15 text-red-400 text-xs font-semibold shrink-0"
                >
                  Șterge
                </button>
              )}
            </div>
          </div>

          {/* Optional Details Toggle */}
          <button
            type="button"
            onClick={() => setShowOptionalFields((v) => !v)}
            className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <span>Detalii opționale (an, durată, rating, descriere, trailer)</span>
            {showOptionalFields ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showOptionalFields && (
            <div className="space-y-3 pt-1">
              <div className="grid grid-cols-3 gap-2.5">
                <input
                  type="text"
                  maxLength={20}
                  value={form.year}
                  onChange={(e) => setForm({ ...form, year: e.target.value })}
                  placeholder="An (ex: 2025)"
                  className="h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
                />
                <input
                  type="text"
                  maxLength={40}
                  value={form.duration}
                  onChange={(e) => setForm({ ...form, duration: e.target.value })}
                  placeholder="Durată (1h 55m)"
                  className="h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
                />
                <input
                  type="text"
                  maxLength={20}
                  value={form.rating}
                  onChange={(e) => setForm({ ...form, rating: e.target.value })}
                  placeholder="Rating (8.5)"
                  className="h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  maxLength={200}
                  value={form.genre}
                  onChange={(e) => setForm({ ...form, genre: e.target.value })}
                  placeholder="Gen (ex: Acțiune, Aventură)"
                  className="h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
                />
                <input
                  type="text"
                  maxLength={500}
                  value={form.trailerUrl}
                  onChange={(e) => setForm({ ...form, trailerUrl: e.target.value })}
                  placeholder="Link trailer YouTube (opțional)"
                  className="h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
                />
              </div>

              <input
                type="text"
                maxLength={1000}
                value={form.cast}
                onChange={(e) => setForm({ ...form, cast: e.target.value })}
                placeholder="Distribuție / Actori (opțional)"
                className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
              />

              <textarea
                rows={3}
                maxLength={4000}
                value={form.plot}
                onChange={(e) => setForm({ ...form, plot: e.target.value })}
                placeholder="Descriere / Sinopsis (opțional)..."
                className="w-full p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs resize-none"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              disabled={savingForm}
              onClick={() => setModalOpen(false)}
              className="h-10 px-4 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs font-medium"
            >
              Anulează
            </button>
            <button
              type="submit"
              disabled={savingForm}
              className="h-10 px-5 rounded-xl bg-[var(--accent)] hover:opacity-95 text-white text-xs font-semibold disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              {savingForm
                ? 'Se salvează...'
                : editingMovie
                ? 'Salvează modificările'
                : 'Adaugă filmul'}
            </button>
          </div>
        </form>
      </div>
    </div>
  ) : null;

  const quickReviewModal = reviewModalMovie ? (() => {
    const existingMyReview = getUserReviewForItem('movie', reviewModalMovie.id, firebaseUser?.uid);
    const modalSummary = getRatingSummary('movie', reviewModalMovie.id);
    const activeStarValue = reviewHoverStars || reviewStars;
    const starLabels = ['Slab', 'Acceptabil', 'Bun', 'Foarte bun', 'Excelent'];
    const isMovieWatched = watchedMovieIds.has(reviewModalMovie.id);

    return (
      <div
        className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        role="dialog"
        aria-modal="true"
        aria-label={`Recenzie pentru ${reviewModalMovie.title}`}
        onClick={() => !savingReview && setReviewModalMovie(null)}
      >
        <div
          className="w-full max-w-lg rounded-2xl bg-[var(--bg-panel)] border border-white/10 p-5 sm:p-6 space-y-4 shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-12 h-16 rounded-lg bg-[var(--bg-card)] overflow-hidden shrink-0 flex items-center justify-center">
                {reviewModalMovie.poster ? (
                  <img
                    src={reviewModalMovie.poster}
                    alt={reviewModalMovie.title}
                    referrerPolicy="strict-origin-when-cross-origin"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Film className="w-5 h-5 text-[var(--text-secondary)]" />
                )}
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-[var(--text-primary)] truncate">
                  {reviewModalMovie.title}
                </h2>
                <p className="text-xs text-[var(--text-secondary)] tabular-nums mt-0.5">
                  {isMovieWatched ? 'Film vizionat' : reviewModalMovie.group}
                  {modalSummary ? ` · Medie ${modalSummary.average.toFixed(1)}/5 (${modalSummary.count})` : ''}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={savingReview}
              onClick={() => setReviewModalMovie(null)}
              aria-label="Închide fereastra de recenzie"
              className="w-9 h-9 rounded-xl bg-[var(--bg-card)] border border-white/10 flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {firebaseUser ? (
            <form onSubmit={handleQuickReviewSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  {existingMyReview ? 'Nota ta (poți actualiza oricând)' : 'Acordă o notă (1–5 stele)'}
                </label>
                <div className="flex items-center gap-2">
                  <div
                    className="flex items-center gap-1"
                    onMouseLeave={() => setReviewHoverStars(0)}
                    role="radiogroup"
                    aria-label="Alege nota în stele"
                  >
                    {[1, 2, 3, 4, 5].map((star) => {
                      const active = star <= activeStarValue;
                      return (
                        <button
                          key={star}
                          type="button"
                          role="radio"
                          aria-checked={reviewStars === star}
                          aria-label={`${star} ${star === 1 ? 'stea' : 'stele'}`}
                          onMouseEnter={() => setReviewHoverStars(star)}
                          onClick={() => setReviewStars(star)}
                          className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center hover:bg-white/5 transition-colors"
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
                  {activeStarValue > 0 && (
                    <span className="text-xs font-semibold text-amber-300 tabular-nums">
                      {activeStarValue}/5 · {starLabels[activeStarValue - 1]}
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Comentariu scurt (opțional)
                </label>
                <textarea
                  rows={3}
                  maxLength={1500}
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder={`Cum ți s-a părut „${reviewModalMovie.title}”?`}
                  className="w-full p-3 rounded-xl bg-[var(--bg-card)] border border-white/10 focus:border-[#38BDF8] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/70 focus:outline-none resize-y"
                />
                <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] tabular-nums">
                  <span>{reviewComment.length} / 1500 caractere</span>
                  <Link
                    to={`/movies/${encodeURIComponent(reviewModalMovie.id)}`}
                    onClick={() => setReviewModalMovie(null)}
                    className="text-[#38BDF8] hover:underline"
                  >
                    Vezi toate recenziile
                  </Link>
                </div>
              </div>

              {reviewError && (
                <p className="text-xs text-red-400 font-medium">{reviewError}</p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {existingMyReview ? (
                  <button
                    type="button"
                    disabled={savingReview}
                    onClick={handleQuickReviewDelete}
                    className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl bg-red-500/10 border border-red-500/30 hover:bg-red-500/20 text-red-300 text-xs font-medium whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Șterge
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={savingReview}
                    onClick={() => setReviewModalMovie(null)}
                    className="h-10 px-4 rounded-xl bg-[var(--bg-card)] border border-white/10 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap shrink-0"
                  >
                    Anulează
                  </button>
                  <button
                    type="submit"
                    disabled={savingReview || reviewStars < 1}
                    className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#38BDF8] hover:brightness-110 text-[#090C12] text-xs font-bold whitespace-nowrap shrink-0 disabled:opacity-45"
                  >
                    {existingMyReview ? <Check className="w-4 h-4" /> : <Send className="w-3.5 h-3.5" />}
                    {savingReview
                      ? 'Se salvează...'
                      : existingMyReview
                        ? 'Actualizează'
                        : 'Publică recenzia'}
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <div className="space-y-3 pt-1">
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                Autentifică-te în contul tău SilTV pentru a acorda stele și a scrie un comentariu pentru filmele vizionate.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReviewModalMovie(null)}
                  className="h-10 px-4 rounded-xl bg-[var(--bg-card)] border border-white/10 text-xs font-medium"
                >
                  Închide
                </button>
                <Link
                  to="/auth/login"
                  className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#38BDF8] text-[#090C12] text-xs font-bold"
                >
                  <LogIn className="w-4 h-4" />
                  Autentificare
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  })() : null;

  const toastBanner = toast ? (
    <div className="fixed bottom-[70px] lg:bottom-5 left-4 right-4 sm:left-auto sm:right-5 z-50 sm:max-w-sm px-4 py-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--accent)] text-xs font-medium shadow-xl flex items-center gap-2.5">
      <span className="flex-1">{toast}</span>
      <button
        type="button"
        onClick={() => setToast(null)}
        aria-label="Închide notificarea"
        className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] p-1"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  ) : null;

  if (selectedMovie) {
    const meta = { ...selectedMovie, ...detailedMeta };
    const progress = watchProgress.find((w) => w.itemId === selectedMovie.id);
    const wlItem = getWatchlistItem('movie', selectedMovie.id);
    const inWatchlist = Boolean(wlItem);
    const detectedPlayback = detectWebMoviePlayback(selectedMovie.url);
    const activePlaybackMode = detectedPlayback.directUrl ? 'direct' : (playbackModeOverride || detectedPlayback.mode);
    const trailerHref = normalizeTrailerHref(meta.trailerUrl);
    const editable = canModifyMovie(selectedMovie);

    return (
      <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col">
        <Header />
        {toastBanner}
        {movieModal}

        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-5 pb-24 lg:py-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => navigate(isCartoonCategory(selectedMovie.group) ? '/desene' : '/movies')}
              className="inline-flex items-center gap-1.5 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] py-1"
            >
              <ArrowLeft className="w-4 h-4" />
              {isCartoonCategory(selectedMovie.group) ? 'Înapoi la Desene' : 'Înapoi la Filme Online'}
            </button>

            {editable && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openEditModal(selectedMovie)}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-xs font-medium"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Editează
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(selectedMovie.id)}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-red-500/10 border border-red-500/30 hover:bg-red-500/20 text-red-400 text-xs font-medium"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Șterge
                </button>
              </div>
            )}
          </div>

          {confirmDeleteId === selectedMovie.id && (
            <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/35 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="text-red-200">
                Sigur vrei să ștergi filmul <strong>„{selectedMovie.title}”</strong>?
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={deletingId === selectedMovie.id}
                  onClick={() => handleDeleteMovie(selectedMovie)}
                  className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-semibold disabled:opacity-50"
                >
                  {deletingId === selectedMovie.id ? 'Se șterge...' : 'Confirmă ștergerea'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="px-3.5 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                >
                  Anulează
                </button>
              </div>
            </div>
          )}

          {playingMovie && (
            activePlaybackMode === 'embed' ? (
              <WebEmbedMoviePlayer
                movie={playingMovie}
                embedUrl={detectedPlayback.embedUrl}
                providerLabel={detectedPlayback.providerLabel}
                onSwitchToDirect={() => setPlaybackModeOverride('direct')}
              />
            ) : (
              <div className="space-y-2">
                <VideoPlayer
                  src={detectedPlayback.directUrl || playingMovie.url}
                  title={playingMovie.title}
                  channelId={playingMovie.id}
                  group={playingMovie.group}
                  mediaType="movie"
                  poster={playingMovie.poster}
                  subtitleUrl={playingMovie.subtitleUrl}
                  subtitleLookupUrl={playingMovie.url}
                  initialPosition={progress?.completed ? 0 : progress?.position || 0}
                  onProgress={handleMovieProgress}
                />
                <div className="flex flex-wrap items-center justify-end gap-2 px-1 text-xs">
                  {!detectedPlayback.directUrl && (
                  <button
                    type="button"
                    onClick={() => setPlaybackModeOverride('embed')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    Deschide ca Player Web (Embed)
                  </button>
                  )}
                  <a
                    href={playingMovie.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Deschide linkul
                  </a>
                </div>
              </div>
            )
          )}

          <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-4 sm:p-6 flex flex-col md:flex-row gap-5 sm:gap-6">
            <div className="w-40 sm:w-44 mx-auto md:mx-0 shrink-0 aspect-[2/3] rounded-xl bg-[var(--bg-card)] overflow-hidden flex items-center justify-center">
              {meta.poster ? (
                <img src={meta.poster} alt={meta.title} referrerPolicy="strict-origin-when-cross-origin" className="w-full h-full object-cover" />
              ) : (
                <Film className="w-10 h-10 text-[var(--text-secondary)]" />
              )}
            </div>

            <div className="flex-1 space-y-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-semibold">{meta.title}</h1>
                  <span className="px-2 py-0.5 rounded-md bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
                    {detectedPlayback.providerLabel}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)] mt-1">
                  <span>{meta.group}</span>
                  {(() => {
                    const communitySummary = getRatingSummary('movie', selectedMovie.id);
                    return communitySummary ? (
                      <>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1 text-amber-300 font-semibold tabular-nums">
                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                          {communitySummary.average.toFixed(1)}/5 ({communitySummary.count}{' '}
                          {communitySummary.count === 1 ? 'recenzie' : 'recenzii'})
                        </span>
                      </>
                    ) : null;
                  })()}
                  {meta.year && (
                    <>
                      <span>·</span>
                      <span className="tabular-nums">{meta.year}</span>
                    </>
                  )}
                  {meta.rating && (
                    <>
                      <span>·</span>
                      <span className="tabular-nums">Rating {meta.rating}</span>
                    </>
                  )}
                  {meta.duration && (
                    <>
                      <span>·</span>
                      <span className="tabular-nums">{meta.duration}</span>
                    </>
                  )}
                  {meta.genre && (
                    <>
                      <span>·</span>
                      <span>{meta.genre}</span>
                    </>
                  )}
                </div>
              </div>

              {meta.plot && <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{meta.plot}</p>}
              {meta.cast && (
                <p className="text-xs text-[var(--text-secondary)]">
                  <strong className="text-[var(--text-primary)]">Distribuție:</strong> {meta.cast}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setPlayingMovie(selectedMovie)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-medium"
                >
                  <Play className="w-4 h-4" />
                  {progress && progress.position > 10 && !progress.completed ? 'Continuă redarea' : 'Redă filmul'}
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    const added = await toggleWatchlist({
                      mediaType: 'movie',
                      itemId: selectedMovie.id,
                      title: selectedMovie.title,
                      poster: selectedMovie.poster,
                      group: selectedMovie.group,
                      url: selectedMovie.url,
                      year: selectedMovie.year,
                    });
                    showToast(
                      added
                        ? `„${selectedMovie.title}” a fost adăugat în Watchlist.`
                        : `„${selectedMovie.title}” a fost eliminat din Watchlist.`
                    );
                  }}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-medium ${
                    inWatchlist
                      ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                      : 'bg-[var(--bg-card)] border-[var(--border-subtle)] hover:border-[var(--accent)]'
                  }`}
                >
                  {inWatchlist ? <BookmarkCheck className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
                  {inWatchlist ? 'În Watchlist' : '+ Watchlist'}
                </button>

                {wlItem && (
                  <select
                    aria-label="Status Watchlist"
                    value={wlItem.status}
                    onChange={(e) =>
                      updateWatchlistProgress('movie', selectedMovie.id, {
                        status: e.target.value as WatchlistStatus,
                      })
                    }
                    className="h-[42px] px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-sm font-medium"
                  >
                    <option value="plan_to_watch">De văzut</option>
                    <option value="watching">În curs</option>
                    <option value="completed">Finalizat</option>
                  </select>
                )}

                <button
                  type="button"
                  onClick={() =>
                    toggleFavorite({
                      mediaType: 'movie',
                      itemId: selectedMovie.id,
                      title: selectedMovie.title,
                      logo: selectedMovie.poster,
                      group: selectedMovie.group,
                      url: selectedMovie.url,
                    })
                  }
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-medium ${
                    isFavorite('movie', selectedMovie.id)
                      ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                      : 'bg-[var(--bg-card)] border-[var(--border-subtle)]'
                  }`}
                >
                  <Star className="w-4 h-4" />
                  {isFavorite('movie', selectedMovie.id) ? 'Favorit' : 'Adaugă la favorite'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const nextCompleted = !progress?.completed;
                    saveWatchProgress({
                      mediaType: 'movie',
                      itemId: selectedMovie.id,
                      title: selectedMovie.title,
                      poster: selectedMovie.poster,
                      url: selectedMovie.url,
                      position: progress?.duration || 100,
                      duration: progress?.duration || 100,
                      completed: nextCompleted,
                    });
                    if (nextCompleted) {
                      showToast(`„${selectedMovie.title}” marcat ca vizionat — lasă o notă cu stele mai jos!`);
                      document.getElementById('movie-reviews')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }
                  }}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-medium whitespace-nowrap shrink-0 ${
                    progress?.completed
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-[var(--bg-card)] border-[var(--border-subtle)]'
                  }`}
                >
                  <Check className="w-4 h-4" />
                  {progress?.completed ? 'Vizionat' : 'Marchează vizionat'}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    document
                      .getElementById('movie-reviews')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-amber-400/50 text-sm font-medium whitespace-nowrap shrink-0"
                >
                  <MessageSquare className="w-4 h-4 text-amber-400" />
                  {(() => {
                    const myRev = getUserReviewForItem('movie', selectedMovie.id, firebaseUser?.uid);
                    return myRev ? `Recenzia mea (${myRev.rating}/5 ★)` : 'Lasă o recenzie';
                  })()}
                </button>

                {trailerHref && (
                  <a
                    href={trailerHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-sm"
                  >
                    Trailer
                  </a>
                )}
              </div>
            </div>
          </div>

          <MediaReviewsSection
            sectionId="movie-reviews"
            mediaType="movie"
            itemId={selectedMovie.id}
            itemTitle={meta.title}
            isWatched={Boolean(progress?.completed || (progress && progress.position > 10))}
          />
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col">
      <Header />
      {toastBanner}
      {movieModal}
      {quickReviewModal}
      <MoviesM3uExportModal
        open={exportM3uOpen}
        onClose={() => setExportM3uOpen(false)}
        items={filteredMovies}
        categoryLabel={selectedCat}
        onNotify={showToast}
      />

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 pt-5 pb-24 lg:py-8 space-y-5 sm:space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
          <div className="flex flex-wrap items-center justify-between sm:justify-start gap-2 sm:gap-3">
            <h1 className="text-xl sm:text-2xl font-semibold">
              {selectedCat === 'Toate' ? 'Filme Online' : selectedCat} ({filteredMovies.length})
            </h1>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[38px] px-3.5 rounded-xl bg-[var(--accent)] hover:opacity-95 text-[#090C12] text-xs sm:text-sm font-semibold shrink-0 shadow-sm"
              >
                <Plus className="w-4 h-4" />
                <span>Adaugă film</span>
              </button>
              {isAdmin && filteredMovies.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => setExportM3uOpen(true)}
                    aria-label="Descarcă sau verifică lista M3U pentru Filme Online"
                    className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3 rounded-xl bg-[var(--bg-panel)] border border-white/10 hover:border-[#38BDF8] text-[var(--text-primary)] text-xs font-medium shrink-0 transition-colors"
                  >
                    <Download className="w-4 h-4 text-[#38BDF8]" />
                    <span>Descarcă M3U</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const built = buildCleanMoviesM3u(filteredMovies, {
                        excludeWebEmbeds: true,
                        groupMode: 'live_movies',
                      });
                      const finalBuilt =
                        built.included.length > 0
                          ? built
                          : buildCleanMoviesM3u(filteredMovies, {
                              excludeWebEmbeds: false,
                              groupMode: 'live_movies',
                            });
                      const ok = await copyTextReliable(finalBuilt.content);
                      if (ok) {
                        showToast(
                          `Lista M3U a fost copiată (${finalBuilt.included.length} streamuri).`
                        );
                      } else {
                        setExportM3uOpen(true);
                        showToast('Deschisă previzualizarea M3U pentru copiere sau descărcare.');
                      }
                    }}
                    aria-label="Copiază lista M3U"
                    title="Copiază M3U în clipboard"
                    className="inline-flex items-center justify-center gap-1.5 min-w-[44px] min-h-[44px] sm:min-h-[38px] px-2.5 rounded-xl bg-[var(--bg-panel)] border border-white/10 hover:border-[#38BDF8] text-[var(--text-primary)] text-xs font-medium shrink-0 transition-colors"
                  >
                    <Copy className="w-4 h-4 text-[#38BDF8]" />
                    <span className="hidden lg:inline">Copiază M3U</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto">
            <div className="relative flex-1 sm:flex-initial min-w-[180px]">
              <Search className="w-4 h-4 text-[var(--text-secondary)] absolute left-3 top-2.5" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Caută film online..."
                className="w-full sm:w-56 h-10 sm:h-9 pl-9 pr-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-sm"
              />
            </div>


<select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'recent' | 'rating' | 'az' | 'year')}
              className="h-10 sm:h-9 px-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-sm"
            >
              <option value="recent">Recente</option>
              <option value="rating">Rating</option>
              <option value="az">A-Z</option>
              <option value="year">An</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar sm:flex-wrap pb-1">
          <button
            type="button"
            onClick={() => setOnlyWatched((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 sm:py-1.5 rounded-xl text-xs font-medium border whitespace-nowrap shrink-0 transition-colors ${
              onlyWatched
                ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                : 'bg-[var(--bg-panel)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Check className="w-3.5 h-3.5" />
            Vizionate <span className="opacity-75 tabular-nums">({watchedMovieIds.size})</span>
          </button>

          {categories.list.length > 1 &&
            categories.list.map((cat) => {
              const count = cat === 'Toate' ? onlineMovies.length : categories.counts.get(cat) || 0;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCat(cat)}
                  className={`px-3.5 py-2 sm:py-1.5 rounded-xl text-xs font-medium border whitespace-nowrap shrink-0 transition-colors ${
                    selectedCat === cat
                      ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                      : 'bg-[var(--bg-panel)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {cat} <span className="opacity-75 tabular-nums">({count})</span>
                </button>
              );
            })}
        </div>

        {filteredMovies.length === 0 ? (
          <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-8 sm:p-10 text-center space-y-4">
            <Film className="w-10 h-10 text-[var(--text-secondary)] mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-medium">Nu există filme în această secțiune.</p>
              <p className="text-xs text-[var(--text-secondary)]">
                Poți adăuga direct un link de film de pe internet (.mp4, .m3u8, YouTube, Vimeo, Google Drive sau Embed) ori poți importa o listă.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-medium"
              >
                <Plus className="w-4 h-4" />
                Adaugă link de film
              </button>
              <Link
                to="/sources"
                className="inline-flex px-4 py-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-sm"
              >
                Importă o listă M3U
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 sm:gap-5">
            {filteredMovies.slice(0, 200).map((m) => {
              const editable = canModifyMovie(m);
              const isConfirming = confirmDeleteId === m.id;
              const saved = isInWatchlist('movie', m.id);
              const ratingSummary = getRatingSummary('movie', m.id);
              const isWatched = watchedMovieIds.has(m.id);
              return (
                <div
                  key={m.id}
                  className="group relative bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-xl overflow-hidden hover:border-[var(--accent)] transition-colors flex flex-col"
                >
                  <Link
                    to={`/movies/${encodeURIComponent(m.id)}`}
                    className="flex-1 flex flex-col"
                  >
                    <div className="aspect-[2/3] w-full bg-[var(--bg-card)] flex items-center justify-center overflow-hidden relative">
                      {m.poster ? (
                        <img
                          src={m.poster}
                          alt={m.title}
                          loading="lazy"
                          referrerPolicy="strict-origin-when-cross-origin"
                          className="w-full h-full object-cover object-center group-hover:scale-[1.03] transition-transform duration-300"
                        />
                      ) : (
                        <Film className="w-8 h-8 text-[var(--text-secondary)]" />
                      )}
                      {ratingSummary ? (
                        <span
                          title={`Medie comunitate: ${ratingSummary.average.toFixed(1)} din 5 (${ratingSummary.count} recenzii)`}
                          className="absolute top-2 left-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-black/75 backdrop-blur-sm border border-amber-400/30 text-[11px] font-semibold text-amber-300 tabular-nums"
                        >
                          <Star className="w-3 h-3 fill-amber-400 text-amber-400 shrink-0" />
                          {ratingSummary.average.toFixed(1)}
                          <span className="text-[10px] font-normal text-white/75">
                            ({ratingSummary.count})
                          </span>
                        </span>
                      ) : m.rating ? (
                        <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-black/70 backdrop-blur-sm text-[11px] font-medium text-white/90 tabular-nums">
                          <Star className="w-3 h-3 text-amber-400 shrink-0" />
                          {m.rating}
                        </span>
                      ) : null}
                      {m.year && (
                        <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-black/70 text-[10px] font-medium text-white tabular-nums">
                          {m.year}
                        </span>
                      )}
                      {isWatched && (
                        <span className="absolute bottom-2 right-2 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-600/90 text-[10px] font-semibold text-white">
                          <Check className="w-2.5 h-2.5" />
                          Vizionat
                        </span>
                      )}
                    </div>
                    <div className="p-2.5 pb-1.5">
                      <div className="text-xs font-semibold line-clamp-2 leading-snug min-h-[2rem]">{m.title}</div>
                      <div className="flex items-center justify-between gap-1.5 text-[11px] text-[var(--text-secondary)] mt-0.5">
                        <span className="truncate">{m.group}</span>
                        {ratingSummary && (
                          <span className="inline-flex items-center gap-0.5 text-amber-300 font-medium tabular-nums shrink-0">
                            <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                            {ratingSummary.average.toFixed(1)}
                          </span>
                        )}
                      </div>
                    </div>
                  </Link>


<button
                    type="button"
                    title={saved ? 'Elimină din Watchlist' : 'Adaugă în Watchlist'}
                    aria-label={saved ? `Elimină ${m.title} din Watchlist` : `Adaugă ${m.title} în Watchlist`}
                    onClick={async () => {
                      const added = await toggleWatchlist({
                        mediaType: 'movie',
                        itemId: m.id,
                        title: m.title,
                        poster: m.poster,
                        group: m.group,
                        url: m.url,
                        year: m.year,
                      });
                      showToast(
                        added
                          ? `„${m.title}” a fost adăugat în Watchlist.`
                          : `„${m.title}” a fost eliminat din Watchlist.`
                      );
                    }}
                    className={`absolute top-2 right-2 w-8 h-8 rounded-lg flex items-center justify-center border transition-colors ${
                      saved
                        ? 'bg-[var(--accent)] border-[var(--accent)] text-white shadow-md'
                        : 'bg-black/65 border-white/15 text-white/85 hover:bg-[var(--accent)] hover:border-[var(--accent)]'
                    }`}
                  >
                    {saved ? <BookmarkCheck className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
                  </button>

                  {editable && !isConfirming && (
                    <div className="px-2 pb-2 pt-0 flex items-center gap-1.5 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={() => openEditModal(m)}
                        aria-label={`Editează ${m.title}`}
                        className="flex-1 h-8 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[11px] font-medium inline-flex items-center justify-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Editează</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(m.id)}
                        aria-label={`Șterge ${m.title}`}
                        className="w-8 h-8 rounded-lg bg-red-500/10 border border-red-500/25 hover:bg-red-500/25 text-red-400 inline-flex items-center justify-center shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {editable && isConfirming && (
                    <div className="p-2 bg-red-500/15 border-t border-red-500/30 space-y-1.5">
                      <div className="text-[11px] text-red-200 font-medium text-center">
                        Ștergi filmul?
                      </div>
                      <div className="grid grid-cols-2 gap-1">
                        <button
                          type="button"
                          disabled={deletingId === m.id}
                          onClick={() => handleDeleteMovie(m)}
                          className="h-7 rounded-lg bg-red-600 hover:bg-red-500 text-white text-[11px] font-semibold disabled:opacity-50"
                        >
                          {deletingId === m.id ? '...' : 'Da'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="h-7 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[11px]"
                        >
                          Nu
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
};
