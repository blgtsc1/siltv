# Politica de Securitate (Security Policy) — SilTV

Securitatea utilizatorilor, protecția datelor (GDPR) și rezistența împotriva atacurilor SSRF/abuzului de proxy sunt prioritare în **SilTV**.

## Versiuni suportate

| Versiune | Suport securitate |
| :--- | :--- |
| `1.x` (`main`) | ✅ Activ |

## Arhitectura de securitate

- **Autentificare server-side & RBAC**: Toate rutele administrative (`/api/admin/*`) și rutele mutabile de conținut (`/api/subtitles/upload`, `/api/subtitles/bind`) validează criptografic Firebase ID Token-ul (`Authorization: Bearer <token>`) sau secretul server-to-server `x-admin-secret` (comparat în timp constant cu `crypto.timingSafeEqual`).
- **Protecție SSRF (`/api/proxy`, `/api/epg`, `/api/facebook-avatar`)**: Validare strictă de protocol (`http`/`https`), rezolvare DNS cu blocarea tuturor adreselor loopback, private, CGNAT, link-local (inclusiv cloud metadata `169.254.169.254`) și multicast, plus limită de redirecturi și dimensiune.
- **Criptare client-side a listelor IPTV**: Utilizatorii pot proteja opțional URL-urile M3U și credențialele Xtream Codes în browser cu **AES-GCM 256-bit** (derivare **PBKDF2-SHA256**, 120.000 iterații) înainte de sincronizarea în Cloud Firestore.
- **Reguli Firestore (`firestore.rules`)**: Politică globală `default-deny`, izolare pe tenant (`request.auth.uid == userId`), validare strictă de schemă și protecție împotriva escaladării privilegiilor (vezi [`security_spec.md`](./security_spec.md)).
- **Rate Limiting & Anti-abuz**: Limite pe IP/utilizator pentru autentificare, Turnstile, YouTube stream resolver, Web Push, subtitrări, proxy și analytics; sistem dedicat de blocare IP sincronizabil cu Nginx.
- **Igienă secrete & GDPR**: Nicio cheie API, credențială SMTP, cheie privată VAPID, adresă IP de vizitator sau email personal nu este stocat în repository-ul Git.

## Raportarea unei vulnerabilități

Dacă descoperi o problemă de securitate:

1. **Nu** deschide un Issue public cu detalii exploatabile.
2. Folosește funcția privată **GitHub Security Advisories** din repository (`Security -> Advisories -> Report a vulnerability`) sau contactează echipa la `admin@siltv.eu` cu subiectul `[SECURITY] SilTV`.
3. Include pașii de reproducere, impactul estimat și eventuale sugestii de remediere.

Ne angajăm să confirmăm primirea raportului în maximum **48 de ore** și să publicăm remedierea cât mai rapid posibil.
