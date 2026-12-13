import fs from 'node:fs';
import path from 'node:path';

const SEO_CATALOG_CACHE_TTL_MS = 5 * 60_000;
const SAFE_DOC_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export const SILTV_SAME_AS = [
  'https://github.com/blgtsc1/siltv',
  'https://huggingface.co/siltv',
  'https://huggingface.co/spaces/siltv/siltv',
  'https://huggingface.co/blgtsc1',
  'https://deepwiki.com/blgtsc1/siltv',
];

const STATIC_ROUTE_META = {
  '/': {
    title: 'SilTV — Player Web IPTV Multi-Dispozitiv (Live TV, VOD, EPG & Addon TV)',
    description:
      'SilTV este un player web IPTV rapid pentru organizarea listelor M3U și Xtream Codes: Live TV, Sport, Filme (VOD), Seriale, Ghid TV EPG XMLTV și aplicații Addon TV (.wgt / .apk).',
    ogType: 'website',
  },
  '/live': {
    title: 'Player Live TV — Liste M3U, HLS & MPEG-TS | SilTV',
    description:
      'Redă și organizează propriile canale Live TV pe genuri (Sport, Știri, General, Filme, Documentare) cu redare HLS/MPEG-TS și ghid TV EPG integrat în SilTV.',
    ogType: 'website',
  },
  '/sport': {
    title: 'Secțiune Sport & Program EPG Live — Player IPTV | SilTV',
    description:
      'Accesează rapid canalele tale de Sport din listele M3U/Xtream și consultă programul EPG actualizat în timp real în playerul SilTV.',
    ogType: 'website',
  },
  '/movies': {
    title: 'Player Filme & VOD — Organizator Media IPTV | SilTV',
    description:
      'Organizează și redă colecția ta de filme și animații VOD din sursele tale IPTV cu suport subtitrări WebVTT, filtrare și listă de vizionare în SilTV.',
    ogType: 'website',
  },
  '/series': {
    title: 'Player Seriale pe Sezoane și Episoade | SilTV',
    description:
      'Organizează serialele din listele tale IPTV pe sezoane și episoade cu reluare automată și sincronizare progres în SilTV.',
    ogType: 'website',
  },
  '/epg': {
    title: 'Ghid TV EPG (XMLTV) & Catch-up | SilTV',
    description:
      'Importă și consultă ghidul TV EPG în format XMLTV pe 24 de ore cu decalaj fus orar configurabil și funcții Catch-up / Timeshift în SilTV.',
    ogType: 'website',
  },
  '/addons': {
    title: 'Addon TV — Aplicații Samsung Tizen (.wgt) & Android TV (.apk) | SilTV',
    description:
      'Descarcă pachetele oficiale SilTV Addon TV pentru Samsung Smart TV Tizen (.wgt), Android / Android TV (.apk) și consultă ghidul de instalare pas cu pas.',
    ogType: 'website',
  },
  '/plans': {
    title: 'Planuri & Activare Cont Player | SilTV',
    description:
      'Consultă planurile de activare pentru sincronizare multi-dispozitiv, profile cu control parental și funcțiile avansate ale playerului SilTV.',
    ogType: 'website',
  },
  '/contact': {
    title: 'Contact & Suport Tehnic | SilTV',
    description:
      'Contactează echipa SilTV pentru suport tehnic, instalarea aplicațiilor pe Smart TV sau configurarea surselor IPTV.',
    ogType: 'website',
  },
  '/about': {
    title: 'Despre SilTV — Player IPTV Open-Source Multi-Dispozitiv',
    description:
      'Află mai multe despre arhitectura, securitatea și declarația legală a playerului web IPTV open-source SilTV.',
    ogType: 'website',
  },
  '/terms': {
    title: 'Termeni de Utilizare | SilTV',
    description: 'Termenii și condițiile de utilizare ale aplicației multimedia SilTV.',
    ogType: 'website',
  },
  '/privacy': {
    title: 'Politica de Confidențialitate & Criptare AES-GCM | SilTV',
    description:
      'Informații GDPR despre protecția datelor și criptarea client-side AES-GCM 256-bit în SilTV.',
    ogType: 'website',
  },
  '/search': {
    title: 'Căutare Canale, Filme & Seriale | SilTV',
    description: 'Caută rapid canale Live TV, filme, seriale și programe EPG în listele tale SilTV.',
    ogType: 'website',
  },
};

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtmlAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function isSafeHttpUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function truncateText(text, maxLen = 160) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

export function createSeoManager({
  rootDir,
  firebaseProjectId,
  hasServiceAccount,
  adminDb,
  firestoreRestBase,
  fromFirestoreDoc,
  fsGetDoc,
}) {
  let seoCatalogCache = {
    fetchedAt: 0,
    movies: [],
    series: [],
    addons: [],
    categories: [],
    pages: [],
  };

  let htmlTemplateCache = { path: '', mtimeMs: 0, content: '' };

  function getPublicSiteOrigin(req) {
    const configured = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
    if (configured && /^https?:\/\//i.test(configured)) {
      return configured;
    }
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
      .split(',')[0]
      .trim();
    const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000')
      .split(',')[0]
      .trim();
    return `${proto}://${host}`;
  }

  function getIndexNowKey() {
    const fromEnv = String(process.env.INDEXNOW_KEY || '').trim();
    if (/^[a-zA-Z0-9-]{8,128}$/.test(fromEnv)) return fromEnv;
    try {
      const keyFile = path.resolve(rootDir, 'data', 'indexnow-key.txt');
      if (fs.existsSync(keyFile)) {
        const fromFile = fs.readFileSync(keyFile, 'utf8').trim();
        if (/^[a-zA-Z0-9-]{8,128}$/.test(fromFile)) return fromFile;
      }
    } catch {
      // Ignore read errors
    }
    return '';
  }

  async function fsQueryPublicCollection(colId, filterField, filterBool, maxItems = 40) {
    if (!firebaseProjectId) return [];
    if (hasServiceAccount && adminDb) {
      try {
        const snap = await adminDb
          .collection(colId)
          .where(filterField, '==', filterBool)
          .limit(maxItems)
          .get();
        return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      } catch {
        return [];
      }
    }
    try {
      const res = await fetch(`${firestoreRestBase()}:runQuery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: colId }],
            where: {
              fieldFilter: {
                field: { fieldPath: filterField },
                op: 'EQUAL',
                value: { booleanValue: filterBool },
              },
            },
            limit: maxItems,
          },
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return [];
      const rows = await res.json();
      if (!Array.isArray(rows)) return [];
      return rows
        .filter((r) => r && r.document)
        .map((r) => {
          const parts = String(r.document.name || '').split('/');
          return { id: parts[parts.length - 1], ...fromFirestoreDoc(r.document) };
        });
    } catch {
      return [];
    }
  }

  async function getPublicSeoCatalog() {
    const now = Date.now();
    if (seoCatalogCache.fetchedAt > 0 && now - seoCatalogCache.fetchedAt < SEO_CATALOG_CACHE_TTL_MS) {
      return seoCatalogCache;
    }
    try {
      const [movies, series, addons, categories, pages] = await Promise.all([
        fsQueryPublicCollection('defaultMovies', 'enabled', true, 30),
        fsQueryPublicCollection('defaultSeries', 'enabled', true, 30),
        fsQueryPublicCollection('tvAddons', 'enabled', true, 20),
        fsQueryPublicCollection('defaultCategories', 'hidden', false, 30),
        fsQueryPublicCollection('configPages', 'published', true, 15),
      ]);
      seoCatalogCache = {
        fetchedAt: now,
        movies,
        series,
        addons,
        categories,
        pages,
      };
    } catch {
      // Keep last known catalog snapshot
    }
    return seoCatalogCache;
  }

  async function resolveRouteMeta(req) {
    const origin = getPublicSiteOrigin(req);
    const rawPath = String(req.path || '/').replace(/\/+$/, '') || '/';
    const canonicalUrl = `${origin}${rawPath === '/' ? '/' : rawPath}`;
    const defaultImage = `${origin}/pwa-512x512.png`;

    const isPrivateRoute =
      rawPath.startsWith('/admin') ||
      rawPath.startsWith('/auth') ||
      rawPath === '/settings' ||
      rawPath === '/sources' ||
      rawPath === '/favorites';

    if (isPrivateRoute) {
      return {
        title: 'Cont & Configurare | SilTV',
        description: 'Acces și configurare cont player IPTV SilTV.',
        canonicalUrl,
        ogType: 'website',
        ogImage: defaultImage,
        robots: 'noindex, nofollow',
        jsonLd: null,
      };
    }

    // Individual Movie SSR metadata
    const movieMatch = rawPath.match(/^\/movies\/([^/]+)$/);
    if (movieMatch?.[1]) {
      let rawId = movieMatch[1];
      try {
        rawId = decodeURIComponent(rawId);
      } catch {
        // Keep raw segment
      }
      const cleanId = rawId.replace(/^defm_/, '');
      if (SAFE_DOC_ID_REGEX.test(cleanId)) {
        const catalog = await getPublicSeoCatalog();
        let movie = catalog.movies.find((m) => m.id === cleanId) || null;
        if (!movie && fsGetDoc) {
          const fetched = await fsGetDoc(`defaultMovies/${cleanId}`, null).catch(() => null);
          if (fetched && fetched.enabled !== false) movie = { id: cleanId, ...fetched };
        }
        if (movie?.title) {
          const yr = movie.year ? ` (${String(movie.year).slice(0, 4)})` : '';
          const title = `${movie.title}${yr} — Catalog VOD | SilTV`;
          const description = truncateText(
            movie.plot || `Detalii și redare media pentru ${movie.title}${yr} în playerul IPTV SilTV.`
          );
          const ogImage = isSafeHttpUrl(movie.poster) || defaultImage;
          return {
            title,
            description,
            canonicalUrl,
            ogType: 'video.movie',
            ogImage,
            robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
            jsonLd: {
              '@context': 'https://schema.org',
              '@graph': [
                {
                  '@type': 'Movie',
                  '@id': `${canonicalUrl}#movie`,
                  name: movie.title,
                  url: canonicalUrl,
                  image: ogImage,
                  description,
                  inLanguage: 'ro-RO',
                  ...(movie.year ? { datePublished: String(movie.year).slice(0, 4) } : {}),
                  publisher: {
                    '@type': 'Organization',
                    name: 'SilTV',
                    url: `${origin}/`,
                    sameAs: SILTV_SAME_AS,
                  },
                },
                {
                  '@type': 'BreadcrumbList',
                  itemListElement: [
                    { '@type': 'ListItem', position: 1, name: 'Acasă', item: `${origin}/` },
                    { '@type': 'ListItem', position: 2, name: 'Filme & VOD', item: `${origin}/movies` },
                    { '@type': 'ListItem', position: 3, name: movie.title, item: canonicalUrl },
                  ],
                },
              ],
            },
          };
        }
      }
    }

    // Individual Series SSR metadata
    const seriesMatch = rawPath.match(/^\/series\/([^/]+)$/);
    if (seriesMatch?.[1]) {
      let rawId = seriesMatch[1];
      try {
        rawId = decodeURIComponent(rawId);
      } catch {
        // Keep raw segment
      }
      const cleanId = rawId.replace(/^defs_/, '');
      if (SAFE_DOC_ID_REGEX.test(cleanId)) {
        const catalog = await getPublicSeoCatalog();
        let seriesItem = catalog.series.find((s) => s.id === cleanId) || null;
        if (!seriesItem && fsGetDoc) {
          const fetched = await fsGetDoc(`defaultSeries/${cleanId}`, null).catch(() => null);
          if (fetched && fetched.enabled !== false) seriesItem = { id: cleanId, ...fetched };
        }
        if (seriesItem?.title) {
          const yr = seriesItem.year ? ` (${String(seriesItem.year).slice(0, 4)})` : '';
          const title = `${seriesItem.title}${yr} — Seriale pe Sezoane | SilTV`;
          const description = truncateText(
            seriesItem.plot || `Sezoane și episoade pentru ${seriesItem.title}${yr} în playerul IPTV SilTV.`
          );
          const ogImage = isSafeHttpUrl(seriesItem.poster) || defaultImage;
          return {
            title,
            description,
            canonicalUrl,
            ogType: 'video.tv_show',
            ogImage,
            robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
            jsonLd: {
              '@context': 'https://schema.org',
              '@graph': [
                {
                  '@type': 'TVSeries',
                  '@id': `${canonicalUrl}#tvseries`,
                  name: seriesItem.title,
                  url: canonicalUrl,
                  image: ogImage,
                  description,
                  inLanguage: 'ro-RO',
                  ...(seriesItem.year ? { startDate: String(seriesItem.year).slice(0, 4) } : {}),
                  publisher: {
                    '@type': 'Organization',
                    name: 'SilTV',
                    url: `${origin}/`,
                    sameAs: SILTV_SAME_AS,
                  },
                },
                {
                  '@type': 'BreadcrumbList',
                  itemListElement: [
                    { '@type': 'ListItem', position: 1, name: 'Acasă', item: `${origin}/` },
                    { '@type': 'ListItem', position: 2, name: 'Seriale', item: `${origin}/series` },
                    { '@type': 'ListItem', position: 3, name: seriesItem.title, item: canonicalUrl },
                  ],
                },
              ],
            },
          };
        }
      }
    }

    const matched = STATIC_ROUTE_META[rawPath] || STATIC_ROUTE_META['/'];
    return {
      title: matched.title,
      description: matched.description,
      canonicalUrl,
      ogType: matched.ogType || 'website',
      ogImage: defaultImage,
      robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
      jsonLd:
        rawPath === '/'
          ? null
          : {
              '@context': 'https://schema.org',
              '@graph': [
                {
                  '@type': 'WebPage',
                  '@id': `${canonicalUrl}#webpage`,
                  name: matched.title,
                  description: matched.description,
                  url: canonicalUrl,
                  inLanguage: 'ro-RO',
                  isPartOf: {
                    '@type': 'WebSite',
                    '@id': `${origin}/#website`,
                    name: 'SilTV',
                    url: `${origin}/`,
                  },
                },
                {
                  '@type': 'Organization',
                  '@id': `${origin}/#organization`,
                  name: 'SilTV',
                  url: `${origin}/`,
                  logo: defaultImage,
                  sameAs: SILTV_SAME_AS,
                },
              ],
            },
    };
  }

  function loadIndexHtmlTemplate(indexFilePath) {
    const stat = fs.statSync(indexFilePath);
    if (
      htmlTemplateCache.path === indexFilePath &&
      htmlTemplateCache.mtimeMs === stat.mtimeMs &&
      htmlTemplateCache.content
    ) {
      return htmlTemplateCache.content;
    }
    const content = fs.readFileSync(indexFilePath, 'utf8');
    htmlTemplateCache = { path: indexFilePath, mtimeMs: stat.mtimeMs, content };
    return content;
  }

  async function renderSpaHtmlWithSeo(req, indexFilePath) {
    let html = loadIndexHtmlTemplate(indexFilePath);
    const meta = await resolveRouteMeta(req);

    const safeTitle = escapeHtmlAttr(meta.title);
    const safeDesc = escapeHtmlAttr(meta.description);
    const safeCanonical = escapeHtmlAttr(meta.canonicalUrl);
    const safeOgType = escapeHtmlAttr(meta.ogType);
    const safeOgImage = escapeHtmlAttr(meta.ogImage);
    const safeRobots = escapeHtmlAttr(meta.robots);

    html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`);
    html = html.replace(
      /<meta\s+name="description"[^>]*>/i,
      `<meta name="description" content="${safeDesc}" />`
    );
    html = html.replace(
      /<meta\s+name="robots"[^>]*>/i,
      `<meta name="robots" content="${safeRobots}" />`
    );
    html = html.replace(
      /<link\s+rel="canonical"[^>]*>/i,
      `<link rel="canonical" href="${safeCanonical}" />`
    );
    html = html.replace(
      /<meta\s+property="og:type"[^>]*>/i,
      `<meta property="og:type" content="${safeOgType}" />`
    );
    html = html.replace(
      /<meta\s+property="og:url"[^>]*>/i,
      `<meta property="og:url" content="${safeCanonical}" />`
    );
    html = html.replace(
      /<meta\s+property="og:title"[^>]*>/i,
      `<meta property="og:title" content="${safeTitle}" />`
    );
    html = html.replace(
      /<meta\s+property="og:description"[^>]*>/i,
      `<meta property="og:description" content="${safeDesc}" />`
    );
    html = html.replace(
      /<meta\s+property="og:image"[^>]*>/i,
      `<meta property="og:image" content="${safeOgImage}" />`
    );
    html = html.replace(
      /<meta\s+name="twitter:title"[^>]*>/i,
      `<meta name="twitter:title" content="${safeTitle}" />`
    );
    html = html.replace(
      /<meta\s+name="twitter:description"[^>]*>/i,
      `<meta name="twitter:description" content="${safeDesc}" />`
    );
    html = html.replace(
      /<meta\s+name="twitter:image"[^>]*>/i,
      `<meta name="twitter:image" content="${safeOgImage}" />`
    );

    if (meta.jsonLd) {
      const jsonStr = JSON.stringify(meta.jsonLd).replace(/</g, '\\u003c');
      html = html.replace(
        /<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
        `<script type="application/ld+json">${jsonStr}</script>`
      );
    }

    return html;
  }

  function registerSeoRoutes(app) {
    app.get('/robots.txt', (req, res) => {
      const origin = getPublicSiteOrigin(req);
      const aiBots = [
        'Googlebot',
        'Google-Extended',
        'Bingbot',
        'OAI-SearchBot',
        'ChatGPT-User',
        'GPTBot',
        'PerplexityBot',
        'ClaudeBot',
        'Applebot-Extended',
      ];
      const privateDisallow = [
        'Disallow: /admin',
        'Disallow: /api/',
        'Disallow: /auth/',
        'Disallow: /settings',
        'Disallow: /sources',
        'Disallow: /favorites',
      ];
      const botBlocks = aiBots.flatMap((bot) => [
        `User-agent: ${bot}`,
        'Allow: /',
        ...privateDisallow,
        '',
      ]);
      const body = [
        'User-agent: *',
        'Allow: /',
        ...privateDisallow,
        '',
        ...botBlocks,
        `Sitemap: ${origin}/sitemap.xml`,
        `# RSS Feed: ${origin}/rss.xml`,
        `# LLM Guide: ${origin}/llms.txt`,
        '',
      ].join('\n');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.status(200).send(body);
    });

    app.get('/llms.txt', async (req, res) => {
      const origin = getPublicSiteOrigin(req);
      const catalog = await getPublicSeoCatalog();
      const today = new Date().toISOString().slice(0, 10);

      const lines = [
        '# SilTV — Player Web IPTV Multi-Dispozitiv',
        '',
        '> SilTV este un player web IPTV open-source (React 19, Vite, Express, Firebase Firestore, PWA) pentru Live TV, Sport, Filme (VOD), Seriale, Ghid TV EPG (XMLTV) cu Catch-up și descărcări Addon TV (.wgt Samsung Tizen Smart TV și .apk Android TV). SilTV este exclusiv un player multimedia; nu găzduiește și nu distribuie conținut protejat prin drepturi de autor.',
        '',
        `- Website live: ${origin}/`,
        '- Cod sursă (GitHub): https://github.com/blgtsc1/siltv',
        '- Documentație AI (DeepWiki): https://deepwiki.com/blgtsc1/siltv',
        '- Hugging Face Org: https://huggingface.co/siltv',
        '- Hugging Face Space: https://huggingface.co/spaces/siltv/siltv',
        `- Sitemap XML: ${origin}/sitemap.xml`,
        `- Flux RSS: ${origin}/rss.xml`,
        `- Ultima actualizare: ${today}`,
        '',
        '## Secțiuni principale',
        `- [Acasă](${origin}/): Pagina principală cu acces rapid la sursele proprii, continuare vizionare și titluri recente.`,
        `- [Player Live TV](${origin}/live): Organizator canale Live TV pe genuri cu redare HLS/MPEG-TS și proxy SSRF-safe.`,
        `- [Secțiune Sport & EPG](${origin}/sport): Vizualizare dedicată canalelor de sport cu program EPG în timp real.`,
        `- [Player Filme & VOD](${origin}/movies): Organizator VOD cu metadate JSON-LD și subtitrări WebVTT.`,
        `- [Player Seriale](${origin}/series): Organizare pe sezoane și episoade cu reluare automată.`,
        `- [Ghid TV EPG (XMLTV)](${origin}/epg): Grilă orară pe 24h cu decalaj fus orar configurabil și Timeshift / Catch-up.`,
        `- [Addon TV (.wgt / .apk)](${origin}/addons): Aplicații dedicate pentru Samsung Tizen Smart TV (.wgt) și Android / Android TV (.apk).`,
        `- [Planuri & Activare](${origin}/plans): Informații despre planurile de sincronizare și activare cont.`,
        `- [Contact & Suport](${origin}/contact): Date de suport tehnic și configurare Smart TV.`,
        `- [Despre SilTV](${origin}/about): Detalii tehnice și declarație legală despre natura de player multimedia.`,
        `- [Termeni de utilizare](${origin}/terms): Condițiile de utilizare ale aplicației SilTV.`,
        `- [Politica de confidențialitate](${origin}/privacy): Protecția datelor și criptarea client-side AES-GCM.`,
        '',
        '## Fluxuri și indexare',
        `- [Sitemap XML](${origin}/sitemap.xml): Lista completă a rutelor publice și a paginilor media indexabile.`,
        `- [RSS 2.0 Feed](${origin}/rss.xml): Flux RSS cu actualizările secțiunilor, pachetelor Addon TV și catalogului.`,
        `- [Robots.txt](${origin}/robots.txt): Reguli explicite de acces pentru crawlere de căutare și agenți AI.`,
      ];

      if (catalog.categories.length > 0) {
        lines.push('', '## Categorii active');
        for (const cat of catalog.categories.slice(0, 20)) {
          const name = String(cat.name || cat.id || '').trim();
          if (name) {
            lines.push(`- [${name}](${origin}/live?genre=${encodeURIComponent(name)})`);
          }
        }
      }

      if (catalog.addons.length > 0) {
        lines.push('', '## Pachete Addon TV (.wgt / .apk)');
        for (const addon of catalog.addons.slice(0, 12)) {
          const name = String(addon.name || addon.id || '').trim();
          const ver = addon.version ? ` v${addon.version}` : '';
          const plat = addon.platform ? ` (${addon.platform})` : '';
          if (name) {
            lines.push(
              `- [${name}${ver}${plat}](${origin}/addons): ${String(addon.description || '').trim().slice(0, 140)}`
            );
          }
        }
      }

      if (catalog.movies.length > 0) {
        lines.push('', '## Catalog VOD recent');
        for (const m of catalog.movies.slice(0, 15)) {
          const title = String(m.title || '').trim();
          if (title && SAFE_DOC_ID_REGEX.test(String(m.id || ''))) {
            const yr = m.year ? ` (${m.year})` : '';
            lines.push(`- [${title}${yr}](${origin}/movies/${encodeURIComponent(m.id)})`);
          }
        }
      }

      if (catalog.series.length > 0) {
        lines.push('', '## Seriale recente');
        for (const s of catalog.series.slice(0, 15)) {
          const title = String(s.title || '').trim();
          if (title && SAFE_DOC_ID_REGEX.test(String(s.id || ''))) {
            const yr = s.year ? ` (${s.year})` : '';
            lines.push(`- [${title}${yr}](${origin}/series/${encodeURIComponent(s.id)})`);
          }
        }
      }

      lines.push(
        '',
        '## Arhitectură & Securitate',
        '- **Frontend**: React 19, TypeScript, Vite 8 (code-splitting pe rute), Tailwind CSS v4, hls.js, mpegts.js, IndexedDB, Web Workers, PWA.',
        '- **Backend**: Node.js + Express 5, proxy SSRF-safe cu verificare DNS anti-IP privat, SSR meta injection, Web Push VAPID, rate limiting.',
        '- **Autentificare & Date**: Firebase Auth (Google + Email verificat), Cloud Firestore cu reguli stricte RBAC, criptare opțională AES-GCM 256-bit (PBKDF2-SHA256) în browser.',
        '- **Licență**: MIT (open-source).',
        ''
      );

      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=1800');
      return res.status(200).send(lines.join('\n'));
    });

    app.get('/rss.xml', async (req, res) => {
      const origin = getPublicSiteOrigin(req);
      const catalog = await getPublicSeoCatalog();
      const nowRfc = new Date().toUTCString();

      const items = [
        {
          title: 'SilTV — Player Web IPTV Live TV, VOD, Seriale & Ghid EPG',
          link: `${origin}/`,
          guid: `${origin}/#home`,
          description:
            'Player IPTV multi-dispozitiv (Web, Samsung Tizen .wgt, Android TV .apk) cu suport M3U, Xtream Codes, EPG XMLTV și Catch-up.',
          pubDate: nowRfc,
        },
        {
          title: 'Secțiune Sport & Program EPG Actualizat — SilTV',
          link: `${origin}/sport`,
          guid: `${origin}/#sport`,
          description: 'Vizualizare rapidă pentru canalele de sport din listele proprii și grila EPG.',
          pubDate: nowRfc,
        },
        {
          title: 'Addon TV — Descărcări Samsung Smart TV (.wgt) & Android TV (.apk)',
          link: `${origin}/addons`,
          guid: `${origin}/#addons`,
          description: 'Pachete oficiale Addon TV și ghid de instalare pas cu pas pentru Smart TV.',
          pubDate: nowRfc,
        },
        {
          title: 'Ghid TV EPG — Program TV XMLTV pe 24 de ore',
          link: `${origin}/epg`,
          guid: `${origin}/#epg`,
          description: 'Ghid TV interactiv cu fus orar configurabil și funcții Catch-up / Timeshift.',
          pubDate: nowRfc,
        },
      ];

      for (const addon of catalog.addons.slice(0, 8)) {
        const name = String(addon.name || '').trim();
        if (!name) continue;
        items.push({
          title: `Addon TV: ${name}${addon.version ? ` v${addon.version}` : ''}`,
          link: `${origin}/addons`,
          guid: `${origin}/addons#${addon.id}`,
          description: String(addon.description || `Pachet Addon TV pentru ${addon.platform || 'Smart TV'}`).slice(0, 300),
          pubDate: nowRfc,
        });
      }

      for (const m of catalog.movies.slice(0, 12)) {
        const title = String(m.title || '').trim();
        if (!title || !SAFE_DOC_ID_REGEX.test(String(m.id || ''))) continue;
        const link = `${origin}/movies/${encodeURIComponent(m.id)}`;
        items.push({
          title: `${title}${m.year ? ` (${m.year})` : ''} — VOD`,
          link,
          guid: link,
          description: String(m.plot || `Detalii și redare pentru ${title} în playerul SilTV.`).slice(0, 300),
          pubDate: nowRfc,
        });
      }

      for (const s of catalog.series.slice(0, 12)) {
        const title = String(s.title || '').trim();
        if (!title || !SAFE_DOC_ID_REGEX.test(String(s.id || ''))) continue;
        const link = `${origin}/series/${encodeURIComponent(s.id)}`;
        items.push({
          title: `${title}${s.year ? ` (${s.year})` : ''} — Serial`,
          link,
          guid: link,
          description: String(s.plot || `Sezoane și episoade pentru ${title} în playerul SilTV.`).slice(0, 300),
          pubDate: nowRfc,
        });
      }

      const xml = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
        '  <channel>',
        '    <title>SilTV — Player IPTV, Ghid EPG &amp; Addon TV</title>',
        `    <link>${escapeXml(origin)}/</link>`,
        `    <atom:link href="${escapeXml(origin)}/rss.xml" rel="self" type="application/rss+xml" />`,
        '    <description>Actualizări, secțiuni, pachete Addon TV (.wgt / .apk) și catalog public pe SilTV.</description>',
        '    <language>ro-ro</language>',
        `    <lastBuildDate>${nowRfc}</lastBuildDate>`,
        ...items.map(
          (it) =>
            `    <item>\n      <title>${escapeXml(it.title)}</title>\n      <link>${escapeXml(it.link)}</link>\n      <guid isPermaLink="false">${escapeXml(it.guid)}</guid>\n      <description>${escapeXml(it.description)}</description>\n      <pubDate>${it.pubDate}</pubDate>\n    </item>`
        ),
        '  </channel>',
        '</rss>',
      ].join('\n');

      res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=1800');
      return res.status(200).send(xml);
    });

    app.get('/sitemap.xml', async (req, res) => {
      const origin = getPublicSiteOrigin(req);
      const today = new Date().toISOString().slice(0, 10);
      const catalog = await getPublicSeoCatalog();

      const urls = [
        { path: '/', priority: '1.0', changefreq: 'daily' },
        { path: '/live', priority: '0.9', changefreq: 'daily' },
        { path: '/sport', priority: '0.95', changefreq: 'hourly' },
        { path: '/movies', priority: '0.9', changefreq: 'daily' },
        { path: '/series', priority: '0.9', changefreq: 'daily' },
        { path: '/epg', priority: '0.8', changefreq: 'hourly' },
        { path: '/addons', priority: '0.9', changefreq: 'weekly' },
        { path: '/plans', priority: '0.8', changefreq: 'weekly' },
        { path: '/contact', priority: '0.6', changefreq: 'monthly' },
        { path: '/about', priority: '0.5', changefreq: 'monthly' },
        { path: '/terms', priority: '0.4', changefreq: 'yearly' },
        { path: '/privacy', priority: '0.4', changefreq: 'yearly' },
        { path: '/llms.txt', priority: '0.7', changefreq: 'daily' },
        { path: '/rss.xml', priority: '0.7', changefreq: 'daily' },
      ];

      for (const m of catalog.movies.slice(0, 30)) {
        if (m?.id && SAFE_DOC_ID_REGEX.test(String(m.id))) {
          urls.push({ path: `/movies/${encodeURIComponent(m.id)}`, priority: '0.75', changefreq: 'weekly' });
        }
      }
      for (const s of catalog.series.slice(0, 30)) {
        if (s?.id && SAFE_DOC_ID_REGEX.test(String(s.id))) {
          urls.push({ path: `/series/${encodeURIComponent(s.id)}`, priority: '0.75', changefreq: 'weekly' });
        }
      }

      const xml = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        ...urls.map(
          (u) =>
            `  <url>\n    <loc>${escapeXml(origin)}${escapeXml(u.path)}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
        ),
        '</urlset>',
      ].join('\n');

      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.status(200).send(xml);
    });

    app.get(/^\/([a-zA-Z0-9-]{8,128})\.txt$/, (req, res, next) => {
      const activeKey = getIndexNowKey();
      const requested = String(req.params[0] || '');
      if (!activeKey || requested !== activeKey) {
        return next();
      }
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.status(200).send(activeKey);
    });
  }

  return {
    registerSeoRoutes,
    renderSpaHtmlWithSeo,
    getPublicSiteOrigin,
  };
}
