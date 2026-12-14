const CARTOON_GROUP_RE =
  /(?:^|[\s/&|-])(desen[e]?|desene\s+animate|anima[tț]i[ei]|cartoon[s]?|copii|kids|anime)(?:$|[\s/&|-])/i;

function stripDiacritics(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Determines whether a VOD movie or series group belongs to the dedicated "Desene" section
 * instead of "Filme Online" or "Seriale".
 */
export function isCartoonCategory(group?: string | null): boolean {
  const clean = stripDiacritics((group || '').trim());
  if (!clean) return false;
  return CARTOON_GROUP_RE.test(clean);
}

export const ONLINE_MOVIE_CATEGORY_PRESETS = [
  'Filme Online',
  'Acțiune',
  'Comedie',
  'Dramă',
  'Thriller',
  'SF & Fantasy',
  'Horror',
  'Documentare',
  'Familie',
];

export const CARTOON_CATEGORY_PRESETS = [
  'Desene',
  'Desene animate',
  'Animație',
  'Copii',
  'Anime',
];

export const ONLINE_SERIES_CATEGORY_PRESETS = [
  'Seriale',
  'Dramă',
  'Comedie',
  'Acțiune',
  'Thriller',
  'SF & Fantasy',
  'Documentare',
  'Familie',
];
