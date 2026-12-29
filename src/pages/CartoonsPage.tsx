import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bookmark,
  BookmarkCheck,
  Captions,
  Check,
  ChevronDown,
  ChevronUp,
  Edit3,
  Film,
  Link2,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Header } from '@/components/Header';
import { useMedia, type MovieFormInput } from '@/contexts/MediaContext';
import { useRatings } from '@/contexts/RatingsContext';
import { useAuth } from '@/contexts/AuthContext';
import { detectWebMoviePlayback, isValidHttpUrl } from '@/lib/webMovieHelper';
import { CARTOON_CATEGORY_PRESETS, isCartoonCategory } from '@/lib/vodCatalog';
import { fetchSilTvTmdbMetadata } from '@/lib/tmdbClient';
import { preserveScrollPosition } from '@/lib/scrollPreserve';
import type { MovieItem } from '@/types/siltv';

const EMPTY_FORM = {
  title: '',
  url: '',
  group: 'Desene',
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

export const CartoonsPage: React.FC = () => {
  const {
    movies,
    watchProgress,
    isInWatchlist,
    toggleWatchlist,
    saveMovie,
    deleteMovie,
  } = useMedia();
  const { getRatingSummary } = useRatings();
  const { isAdmin, getIdToken } = useAuth();

  const [selectedCat, setSelectedCat] = useState('Toate');
  const [onlyWatched, setOnlyWatched] = useState(false);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'rating' | 'az' | 'year'>('recent');

  // Add / Edit cartoon movie modal state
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
      setFormError('Introdu titlul desenului sau un ID/link TMDB.');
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

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 4000);
  };

  const canModifyMovie = (m: MovieItem) => isAdmin || m.sourceId !== 'default_admin';

  const cartoonMovies = useMemo(
    () => movies.filter((m) => isCartoonCategory(m.group)),
    [movies]
  );

  const watchedIds = useMemo(() => {
    const ids = new Set<string>();
    for (const wp of watchProgress) {
      if (wp.mediaType === 'movie' && (wp.completed || wp.position > 10)) {
        ids.add(wp.itemId);
      }
    }
    return ids;
  }, [watchProgress]);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of cartoonMovies) {
      const grp = m.group || 'Desene';
      counts.set(grp, (counts.get(grp) || 0) + 1);
    }
    const sorted = Array.from(counts.keys()).sort((a, b) => a.localeCompare(b, 'ro'));
    return {
      list: ['Toate', ...sorted],
      counts,
    };
  }, [cartoonMovies]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = cartoonMovies.filter((item) => {
      if (onlyWatched && !watchedIds.has(item.id)) return false;
      if (selectedCat !== 'Toate' && item.group !== selectedCat) return false;
      if (
        q &&
        !item.title.toLowerCase().includes(q) &&
        !(item.group || '').toLowerCase().includes(q) &&
        !(item.genre || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'az') return a.title.localeCompare(b.title, 'ro');
      if (sortBy === 'rating') {
        const sumA = getRatingSummary('movie', a.id);
        const sumB = getRatingSummary('movie', b.id);
        const scoreA = sumA?.average ? sumA.average * 2 : Number(a.rating || 0);
        const scoreB = sumB?.average ? sumB.average * 2 : Number(b.rating || 0);
        return scoreB - scoreA;
      }
      if (sortBy === 'year') return Number(b.year || 0) - Number(a.year || 0);
      return (b.addedAt || 0) - (a.addedAt || 0);
    });
  }, [cartoonMovies, onlyWatched, watchedIds, selectedCat, search, sortBy, getRatingSummary]);

  const openAddModal = () => {
    setEditingMovie(null);
    setForm({
      ...EMPTY_FORM,
      group: selectedCat !== 'Toate' ? selectedCat : 'Desene',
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
      group: movie.group || 'Desene',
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

  const handleSubtitleFileUpload = async (file: File) => {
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
      setFormError('Introdu titlul desenului.');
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
        group: form.group.trim() || 'Desene',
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
          ? `„${saved.title}” a fost actualizat.`
          : `„${saved.title}” a fost adăugat în Desene.`
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Nu s-a putut salva desenul.');
    } finally {
      setSavingForm(false);
    }
  };

  const handleDeleteMovie = async (movie: MovieItem) => {
    const restoreScroll = preserveScrollPosition();
    setDeletingId(movie.id);
    try {
      await deleteMovie(movie);
      setConfirmDeleteId(null);
      showToast(`„${movie.title}” a fost șters din listă.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Nu s-a putut șterge desenul.');
    } finally {
      setDeletingId(null);
      restoreScroll();
    }
  };

  const detectedFormPlayback = form.url.trim() ? detectWebMoviePlayback(form.url) : null;

  return (
    <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col">
      <Header />

      {toast && (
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
      )}

      {modalOpen && (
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
                    {editingMovie ? 'Editează desenul' : 'Adaugă desen animat'}
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {isAdmin
                      ? 'Salvat global în categoria Desene (vizibil pe toate dispozitivele).'
                      : 'Salvat în lista ta locală de Desene.'}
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
                  Titlu desen *
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    required
                    maxLength={200}
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    placeholder="Ex: Tom & Jerry, Frozen, Shrek sau ID TMDB..."
                    className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-sm focus:outline-none focus:border-[var(--accent)]"
                  />
                  {isAdmin && (
                    <button
                      type="button"
                      disabled={fetchingTmdb || !form.title.trim()}
                      onClick={handleFetchTmdb}
                      title="Completează automat datele desenului din TMDB"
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
                  Link video *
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
                      Detectat automat: <strong>{detectedFormPlayback.providerLabel}</strong>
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
                    list="cartoon-category-presets"
                    maxLength={120}
                    value={form.group}
                    onChange={(e) => setForm({ ...form, group: e.target.value })}
                    placeholder="Desene, Animație, Copii..."
                    className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-sm"
                  />
                  <datalist id="cartoon-category-presets">
                    {CARTOON_CATEGORY_PRESETS.map((cat) => (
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

              {/* Subtitles input & upload */}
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
                    placeholder="URL subtitrare (.vtt / .srt) sau încarcă fișier"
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
                          if (f) handleSubtitleFileUpload(f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowOptionalFields((v) => !v)}
                className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <span>Detalii opționale (an, durată, rating, descriere)</span>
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
                      placeholder="An"
                      className="h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
                    />
                    <input
                      type="text"
                      maxLength={40}
                      value={form.duration}
                      onChange={(e) => setForm({ ...form, duration: e.target.value })}
                      placeholder="Durată"
                      className="h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
                    />
                    <input
                      type="text"
                      maxLength={20}
                      value={form.rating}
                      onChange={(e) => setForm({ ...form, rating: e.target.value })}
                      placeholder="Rating"
                      className="h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
                    />
                  </div>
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
                  className="h-10 px-5 rounded-xl bg-[var(--accent)] hover:opacity-95 text-[#090C12] text-xs font-semibold disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  {savingForm ? 'Se salvează...' : editingMovie ? 'Salvează modificările' : 'Adaugă desenul'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 pt-5 pb-24 lg:py-8 space-y-5 sm:space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
          <div className="flex flex-wrap items-center justify-between sm:justify-start gap-2 sm:gap-3">
            <h1 className="text-xl sm:text-2xl font-semibold inline-flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[var(--accent)]" />
              <span>
                {selectedCat === 'Toate' ? 'Desene' : selectedCat} ({filteredItems.length})
              </span>
            </h1>
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[38px] px-3.5 rounded-xl bg-[var(--accent)] hover:opacity-95 text-[#090C12] text-xs sm:text-sm font-semibold shrink-0 shadow-sm"
            >
              <Plus className="w-4 h-4" />
              <span>Adaugă desen</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto">
            <div className="relative flex-1 sm:flex-initial min-w-[180px]">
              <Search className="w-4 h-4 text-[var(--text-secondary)] absolute left-3 top-2.5" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Caută desen animat..."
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

        {/* Filter Chips */}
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
            Vizionate
          </button>

          {categories.list.length > 1 &&
            categories.list.map((cat) => {
              const count = cat === 'Toate' ? cartoonMovies.length : categories.counts.get(cat) || 0;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCat(cat)}
                  className={`px-3.5 py-2 sm:py-1.5 rounded-xl text-xs font-medium border whitespace-nowrap shrink-0 transition-colors ${
                    selectedCat === cat
                      ? 'bg-[var(--accent)] border-[var(--accent)] text-[#090C12] font-semibold'
                      : 'bg-[var(--bg-panel)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {cat} <span className="opacity-75 tabular-nums">({count})</span>
                </button>
              );
            })}
        </div>

        {filteredItems.length === 0 ? (
          <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-8 sm:p-10 text-center space-y-4">
            <Sparkles className="w-10 h-10 text-[var(--text-secondary)] mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-medium">Nu există desene în această secțiune.</p>
              <p className="text-xs text-[var(--text-secondary)]">
                Adaugă un desen animat direct sau setează categoria „Desene” / „Animație” unui titlu.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--accent)] text-[#090C12] text-sm font-semibold"
              >
                <Plus className="w-4 h-4" />
                Adaugă desen
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 sm:gap-5">
            {filteredItems.slice(0, 200).map((item) => {
              const targetUrl = `/movies/${encodeURIComponent(item.id)}`;
              const editable = canModifyMovie(item);
              const isConfirming = confirmDeleteId === item.id;
              const saved = isInWatchlist('movie', item.id);
              const ratingSummary = getRatingSummary('movie', item.id);
              const isWatched = watchedIds.has(item.id);

              return (
                <div
                  key={item.id}
                  className="group relative bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-xl overflow-hidden hover:border-[var(--accent)] transition-colors flex flex-col"
                >
                  <Link to={targetUrl} className="flex-1 flex flex-col">
                    <div className="aspect-[2/3] w-full bg-[var(--bg-card)] flex items-center justify-center overflow-hidden relative">
                      {item.poster ? (
                        <img
                          src={item.poster}
                          alt={item.title}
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
                          className="absolute top-2 left-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-black/75 border border-amber-400/30 text-[11px] font-semibold text-amber-300 tabular-nums"
                        >
                          <Star className="w-3 h-3 fill-amber-400 text-amber-400 shrink-0" />
                          {ratingSummary.average.toFixed(1)}
                        </span>
                      ) : item.rating ? (
                        <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-black/70 text-[11px] font-medium text-white/90 tabular-nums">
                          <Star className="w-3 h-3 text-amber-400 shrink-0" />
                          {item.rating}
                        </span>
                      ) : null}

                      {item.year && (
                        <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-black/70 text-[10px] font-medium text-white tabular-nums">
                          {item.year}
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
                      <div className="text-xs font-semibold line-clamp-2 leading-snug min-h-[2rem]">
                        {item.title}
                      </div>
                      <div className="flex items-center justify-between gap-1.5 text-[11px] text-[var(--text-secondary)] mt-0.5">
                        <span className="truncate">{item.group}</span>
                      </div>
                    </div>
                  </Link>

                  <button
                    type="button"
                    title={saved ? 'Elimină din Watchlist' : 'Adaugă în Watchlist'}
                    aria-label={saved ? `Elimină ${item.title} din Watchlist` : `Adaugă ${item.title} în Watchlist`}
                    onClick={async () => {
                      const added = await toggleWatchlist({
                        mediaType: 'movie',
                        itemId: item.id,
                        title: item.title,
                        poster: item.poster,
                        group: item.group,
                        url: item.url,
                        year: item.year,
                      });
                      showToast(
                        added
                          ? `„${item.title}” a fost adăugat în Watchlist.`
                          : `„${item.title}” a fost eliminat din Watchlist.`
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
                        onClick={() => openEditModal(item)}
                        aria-label={`Editează ${item.title}`}
                        className="flex-1 h-8 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[11px] font-medium inline-flex items-center justify-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Editează</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(item.id)}
                        aria-label={`Șterge ${item.title}`}
                        className="w-8 h-8 rounded-lg bg-red-500/10 border border-red-500/25 hover:bg-red-500/25 text-red-400 inline-flex items-center justify-center shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {editable && isConfirming && (
                    <div className="p-2 bg-red-500/15 border-t border-red-500/30 space-y-1.5">
                      <div className="text-[11px] text-red-200 font-medium text-center">
                        Ștergi desenul?
                      </div>
                      <div className="grid grid-cols-2 gap-1">
                        <button
                          type="button"
                          disabled={deletingId === item.id}
                          onClick={() => handleDeleteMovie(item)}
                          className="h-7 rounded-lg bg-red-600 hover:bg-red-500 text-white text-[11px] font-semibold disabled:opacity-50"
                        >
                          {deletingId === item.id ? '...' : 'Da'}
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
