# SilTV — Player Web IPTV Multi-Dispozitiv (Live TV, VOD, Seriale, EPG & Addon TV)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Live Site](https://img.shields.io/badge/Live-siltv.eu-0ea5e9.svg)](https://siltv.eu)
[![React 19](https://img.shields.io/badge/React-19-61DAFB.svg?logo=react&logoColor=white)](https://react.dev/)
[![Vite 8](https://img.shields.io/badge/Vite-8-646CFF.svg?logo=vite&logoColor=white)](https://vite.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6.svg?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Express 5](https://img.shields.io/badge/Express-5-000000.svg?logo=express&logoColor=white)](https://expressjs.com/)
[![Firebase](https://img.shields.io/badge/Firebase-Auth%20%26%20Firestore-FFCA28.svg?logo=firebase&logoColor=black)](https://firebase.google.com/)
[![DeepWiki](https://img.shields.io/badge/DeepWiki-Docs-7c3aed.svg)](https://deepwiki.com/blgtsc1/siltv)
[![Hugging Face](https://img.shields.io/badge/Hugging%20Face-siltv-FFD21E.svg?logo=huggingface&logoColor=black)](https://huggingface.co/siltv)

> **Notă legală:** **SilTV este exclusiv un player multimedia IPTV.** Aplicația nu găzduiește, nu oferă și nu distribuie niciun canal TV, film, serial sau conținut protejat prin drepturi de autor (cu excepția listei opționale „Demo” ce conține 3 streamuri publice de test). Utilizatorii își adaugă propriile liste M3U/M3U8, conturi Xtream Codes sau canale manuale.

---

## English Summary

**SilTV** ([https://siltv.eu](https://siltv.eu)) is an open-source, cross-device **IPTV Web Player & Media Hub** built with **React 19, TypeScript, Vite 8, Tailwind CSS v4, Express 5, and Firebase (Auth + Cloud Firestore)**. It supports **Live TV (HLS / MPEG-TS / native video)**, **Movies (VOD)**, **TV Series**, **24-hour XMLTV EPG with Catch-up / Timeshift**, **client-side AES-GCM 256-bit playlist encryption**, an **SSRF-protected streaming proxy**, **PWA & 10-foot Smart TV UI**, **Addon TV package distribution (`.wgt` Samsung Tizen & `.apk` Android TV)**, and full **SEO + AI search indexing** (`/llms.txt`, `/rss.xml`, `/sitemap.xml`, JSON-LD, AI-crawler-friendly `/robots.txt`, and **IndexNow**).

---

## Linkuri oficiale & Indexare AI

| Resursă | URL | Descriere |
| :--- | :--- | :--- |
| **Platforma Live** | [https://siltv.eu](https://siltv.eu) | Aplicația web SilTV în producție |
| **GitHub Repository** | [https://github.com/blgtsc1/siltv](https://github.com/blgtsc1/siltv) | Cod sursă complet (Licență MIT) |
| **DeepWiki (AI Docs)** | [https://deepwiki.com/blgtsc1/siltv](https://deepwiki.com/blgtsc1/siltv) | Documentație interactivă generată automat pentru arhitectură |
| **Hugging Face Org** | [https://huggingface.co/siltv](https://huggingface.co/siltv) | Organizația oficială SilTV pe Hugging Face Hub |
| **Hugging Face Space** | [https://huggingface.co/spaces/siltv/siltv](https://huggingface.co/spaces/siltv/siltv) | Pagină de prezentare și gateway către resursele SilTV |
| **Index AI live (`llms.txt`)** | [https://siltv.eu/llms.txt](https://siltv.eu/llms.txt) | Index dinamic în format `llms.txt` pentru motoare AI |
| **Ghid LLM (repo)** | [`./llms.txt`](./llms.txt) | Document de referință pentru asistenți și crawlere LLM |
| **Sitemap XML** | [https://siltv.eu/sitemap.xml](https://siltv.eu/sitemap.xml) | Harta rutelor și a catalogului public |
| **Flux RSS 2.0** | [https://siltv.eu/rss.xml](https://siltv.eu/rss.xml) | Flux RSS cu secțiuni, Addon TV și actualizări |

---

## Funcționalități principale

- **Live TV, Sport, Filme (VOD) și Seriale**: detecție automată la import, filtrare după gen/an/rating, căutare globală (`Ctrl+K` sau `/`), sortare și redare cu `hls.js`, `mpegts.js` și `<video>` nativ (Safari/MP4/WebM).
- **Ghid TV (EPG XMLTV)**: import din URL (`.xml` / `.xml.gz`) sau fișier local într-un Web Worker, asociere automată pe `tvg-id` și nume normalizat, grilă orară pe 24h, decalaj fus orar configurabil și **Catch-up / Timeshift**.
- **Import surse IPTV**: URL M3U/M3U8, fișier/text M3U (parser Web Worker optimizat pentru liste de 50.000+ intrări), cont Xtream Codes (`player_api.php`) și canale manuale.
- **Addon TV (`.wgt` & `.apk`)**: pagină dedicată de descărcare pentru aplicațiile Samsung Smart TV Tizen (`.wgt`) și Android / Android TV (`.apk`) cu statistici de descărcare și verificări SHA-256.
- **Criptare client-side a listelor**: criptare opțională în browser cu **AES-GCM 256-bit** (cheie derivată cu **PBKDF2-SHA256**, 120.000 iterații) înainte de sincronizarea în Cloud Firestore. Serverul și baza de date nu au acces la fraza secretă.
- **Securitate și aprobare manuală**: autentificare Google + Email/Parolă verificată, Cloudflare Turnstile, blocare domenii temporare, aprobare manuală a conturilor noi (`pending` -> `approved` / `rejected` / `blocked`), rate limiting, blocare IP sincronizabilă cu Nginx și proxy SSRF-safe (`/api/proxy`).
- **Panou complet de administrare (`/admin`)**: gestionare utilizatori, personalizare branding și aspect live fără rebuild (`onSnapshot`), editor CMS Markdown, management conținut și subtitrări WebVTT, Web Push VAPID, SMTP & alerte de sistem, monitorizare erori/audit log, istoric versiuni cu rollback și backup JSON.
- **PWA & TV 10-foot UI**: instalabil offline (Service Worker + Manifest), scurtături tastatură/telecomandă TV, profile multiple cu control parental (PIN PBKDF2), subtitrări `.srt` -> `.vtt` și Screen Wake Lock.
- **SEO & Indexare AI**: JSON-LD dinamic (`WebApplication`, `Organization`, `Movie`, `TVSeries`, `BroadcastChannel`, `BreadcrumbList`), `/robots.txt` cu permisiuni explicite pentru crawlere AI, `/llms.txt`, `/rss.xml`, `/sitemap.xml` și script **IndexNow** (`scripts/indexnow-ping.mjs`).

---

## Arhitectură

```text
siltv/
├── server.js                      # Backend Express 5 (Proxy SSRF-safe, EPG, Subtitrări, Push, Admin API, SEO/llms.txt/RSS)
├── index.html                     # Shell SPA cu OpenGraph, Twitter Cards, JSON-LD și entity graph
├── firestore.rules                # Reguli de securitate Cloud Firestore (default-deny + RBAC)
├── security_spec.md               # Invarianți de securitate și scenarii adversariale
├── AGENTS.md                      # Ghid pentru agenți AI
├── SECURITY.md                    # Politică de securitate și raportare vulnerabilități
├── llms.txt                       # Index static pentru LLM-uri
├── scripts/
│   └── indexnow-ping.mjs          # Notificare IndexNow pentru sitemap + /llms.txt
└── src/
    ├── components/                # AppShell, VideoPlayer, SeoManager, ChatWidget, panouri Admin
    ├── contexts/                  # Auth, AppConfig, Media, Ratings, PushNotifications
    ├── lib/                       # Firebase, AES-GCM Crypto, M3U/XMLTV/Xtream parsers, IndexedDB
    ├── pages/                     # Home, LiveTV, Movies, Series, EPG, Addons, Plans, Contact, Admin
    └── workers/                   # Web Workers (M3U & EPG XMLTV)
```

---

## Instalare și configurare

### 1. Cerințe preliminare

- **Node.js 20+** și **npm**
- Un proiect **Firebase** (Authentication cu Email/Password + Google, Cloud Firestore cu regulile din `firestore.rules`)
- Opțional: **Cloudflare Turnstile**, cont **SMTP**, cheie **Stripe**

### 2. Configurare variabile de mediu

Copiază șabloanele de configurare și completează valorile tale locale (nu comite niciodată fișierele cu secrete în Git):

```bash
cp .env.example .env
cp firebase-applet-config.example.json firebase-applet-config.json
```

Variabile principale din `.env`:

- `PORT=3000`, `APP_URL=https://siltv.eu`
- `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`, `VITE_FIRESTORE_DATABASE_ID`
- `FIREBASE_SERVICE_ACCOUNT=/opt/siltv/service-account.json`
- `ADMIN_EMAIL` și `VITE_ADMIN_EMAIL` — adresa administratorului principal
- `ADMIN_API_SECRET` — secret generat cu `openssl rand -hex 32` pentru cron-uri locale (`x-admin-secret`)
- `VITE_TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` — protecție anti-roboți Cloudflare Turnstile
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` — notificări email opționale
- `STRIPE_SECRET_KEY` — opțional pentru Stripe Checkout
- `INDEXNOW_HOST`, `INDEXNOW_KEY` — opțional pentru trimiterea automată către IndexNow

### 3. Dezvoltare și verificare

```bash
npm install
npm run dev        # Vite middleware + Express pe portul 3000
npm run typecheck  # Verificare TypeScript (tsc --noEmit)
npm run lint       # Verificare ESLint + Firebase Security Rules
npm run build      # Build de producție în dist/
```

### 4. Producție cu PM2 & Nginx

```bash
npm install
npm run build
pm2 start server.js --name siltv --env production
pm2 save
```

Exemplu Nginx Reverse Proxy optimizat pentru streaming video (`proxy_buffering off`):

```nginx
server {
    listen 80;
    server_name siltv.eu;

    client_max_body_size 125M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        proxy_buffering off;
        proxy_request_buffering off;
        proxy_read_timeout 300s;
        proxy_send_timeout 300s;
    }
}
```

### 5. Ping IndexNow (indexare rapidă Bing / ecosistem Search)

```bash
node scripts/indexnow-ping.mjs
```

---

## Securitate

Consultă [`SECURITY.md`](./SECURITY.md) și [`security_spec.md`](./security_spec.md) pentru politica completă de securitate, protecția SSRF, autentificarea server-side (`Firebase ID Token` / `x-admin-secret`), criptarea client-side AES-GCM și invarianții Firestore.

---

## Licență

Distribuit sub licența **MIT**. Vezi [`LICENSE`](./LICENSE) pentru detalii.
