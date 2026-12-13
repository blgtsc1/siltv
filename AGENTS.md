# AGENTS.md — Ghid pentru Agenți AI & Contribuitori (SilTV)

Acest fișier descrie arhitectura, convențiile de cod, regulile stricte de securitate și comenzile de verificare pentru proiectul **SilTV** ([https://siltv.eu](https://siltv.eu)).

## 1. Prezentare generală

**SilTV** este un player web IPTV open-source (React 19 + TypeScript + Vite 8 + Express 5 + Firebase Auth/Firestore + PWA) pentru **Live TV**, **Sport**, **Filme (VOD)**, **Seriale**, **Ghid TV EPG (XMLTV)** cu **Catch-up/Timeshift** și distribuție **Addon TV** (`.wgt` Samsung Tizen Smart TV / `.apk` Android TV).

> **Important (conformitate & scop):** SilTV este exclusiv un player multimedia. Aplicația nu găzduiește și nu distribuie conținut protejat prin drepturi de autor; utilizatorii își adaugă propriile liste M3U/M3U8, conturi Xtream Codes sau canale manuale.

## 2. Structura proiectului

```text
siltv/
├── server.js                      # Backend Express 5: proxy SSRF-safe, EPG, subtitrări, Web Push, SEO (/robots.txt, /sitemap.xml, /rss.xml, /llms.txt), admin API
├── index.html                     # Shell HTML SPA cu metadate OpenGraph, Twitter, JSON-LD și linkuri rel="me"
├── firestore.rules                # Reguli de securitate Cloud Firestore (default-deny + RBAC + validare de schemă)
├── security_spec.md               # Invarianți de securitate Firestore și scenarii adversariale
├── llms.txt                       # Ghid static pentru LLM-uri și indexare AI (complementar rutei live /llms.txt)
├── scripts/
│   └── indexnow-ping.mjs          # Trimitere automată URL-uri din sitemap + /llms.txt către IndexNow API
├── public/                        # Active statice PWA (manifest/icoane, Service Worker sw.js)
└── src/
    ├── App.tsx                    # Rutare React Router 7, VisitTracker, SeoManager, ErrorBoundary
    ├── components/                # UI reutilizabil: AppShell, VideoPlayer, SeoManager, ChatWidget, panouri Admin (src/components/admin/)
    ├── contexts/                  # AuthContext, AppConfigContext, MediaContext, RatingsContext, PushNotificationsContext
    ├── hooks/                     # useOnlineStatus, usePWAInstall
    ├── lib/                       # firebase.ts, defaults.ts, crypto.ts (AES-GCM), m3uParser.ts, xmltv.ts, xtream.ts, hlsHelper.ts, indexedDb.ts
    ├── pages/                     # HomePage, LiveTvPage, MoviesPage, SeriesPage, EpgPage, AddonsPage, AdminPanelPage, PlansPage, ContactPage etc.
    ├── types/                     # Definiții TypeScript (siltv.ts)
    └── workers/                   # Web Workers pentru parsare M3U și XMLTV fără blocarea UI
```

## 3. Reguli obligatorii de securitate & igienă

1. **Zero secrete în Git:**
   - Nu comite niciodată `.env`, `.env.local`, `firebase-applet-config.json`, chei de cont de serviciu (`*service-account*.json`), `.siltv-secrets.json`, `.siltv-analytics.json`, `data/` (chei VAPID, IP-uri blocate, abonamente push, binare `.apk`/`.wgt`) sau `uploads/`.
   - Folosește exclusiv variabile de mediu documentate în `.env.example` și șablonul `firebase-applet-config.example.json`.
   - Nu hardcoda adrese de email personale, numere de telefon sau IP-uri reale în codul sursă.
2. **Protecție API server-side (`server.js`):**
   - Toate rutele `/api/admin/*` și rutele mutabile de conținut (`/api/subtitles/upload`, `/api/subtitles/bind`) trebuie protejate cu `requireAuth` + `requireAdmin`.
   - Autentificarea acceptă **Firebase ID Token** (`Authorization: Bearer <token>`) verificat server-side sau, pentru cron-uri locale, header-ul `x-admin-secret` comparat cu `crypto.timingSafeEqual` față de `process.env.ADMIN_API_SECRET`.
   - Endpoint-urile publice (`/api/proxy`, `/api/epg`, `/api/yt-stream/*`, `/api/facebook-avatar`, `/api/auth/*`, `/api/push/*`, `/api/analytics/visit`) trebuie să păstreze rate limiting activ și validare SSRF (blocare IP-uri private/loopback/link-local și rezolvare DNS).
3. **Criptare client-side (`src/lib/crypto.ts`):**
   - Nu slăbi parametrii criptografici (AES-GCM 256-bit, PBKDF2-SHA256, 120.000 iterații) și nu transmite fraza secretă către server.
4. **Reguli Firestore (`firestore.rules`):**
   - Păstrează modelul `default-deny` și rulează ESLint (include `@firebase/eslint-plugin-security-rules`) după orice modificare.

## 4. Comenzi de verificare (obligatorii înainte de commit / PR)

```bash
npm install
npm run typecheck   # tsc --noEmit (trebuie să treacă cu 0 erori)
npm run lint        # eslint . (trebuie să treacă cu 0 erori)
npm run build       # vite build (confirmă generarea curată a folderului dist/)
```

## 5. Rute publice de indexare & SEO

- `/robots.txt` — permisiuni explicite pentru crawlere de căutare și agenți AI (`Googlebot`, `Google-Extended`, `Bingbot`, `OAI-SearchBot`, `ChatGPT-User`, `GPTBot`, `PerplexityBot`, `ClaudeBot`, `Applebot-Extended`)
- `/llms.txt` — index dinamic pentru sisteme AI cu secțiuni, categorii, pachete Addon TV și catalog recent
- `/sitemap.xml` — sitemap dinamic XML cu rutele publice și paginile media
- `/rss.xml` — flux RSS 2.0 cu actualizările platformei
- `node scripts/indexnow-ping.mjs` — notificare rapidă IndexNow pentru URL-urile din sitemap + `/llms.txt`
