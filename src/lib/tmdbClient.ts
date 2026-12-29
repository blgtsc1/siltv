export interface SilTvTmdbResult {
  tmdbId: string;
  title: string;
  year: string;
  rating: string;
  duration: string;
  genres: string[];
  genre: string;
  plot: string;
  cast: string;
  director: string;
  poster: string;
  trailerUrl: string;
}

export async function fetchSilTvTmdbMetadata(
  token: string,
  params: { input?: string; query?: string; year?: string; mediaType?: 'movie' | 'tv' }
): Promise<SilTvTmdbResult> {
  const qs = new URLSearchParams();
  if (params.input?.trim()) qs.set('input', params.input.trim());
  if (params.query?.trim()) qs.set('query', params.query.trim());
  if (params.year?.trim()) qs.set('year', params.year.trim());
  if (params.mediaType) qs.set('mediaType', params.mediaType);

  const res = await fetch(`/api/admin/tmdb?${qs.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => null)) as
    | (SilTvTmdbResult & { error?: string })
    | null;
  if (!res.ok || !data) {
    throw new Error(data?.error || `Nu s-au găsit date TMDB (HTTP ${res.status}).`);
  }
  return data;
}
