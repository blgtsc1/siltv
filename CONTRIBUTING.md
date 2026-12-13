# Contribuții la SilTV (Contributing Guide)

Îți mulțumim pentru interesul de a contribui la **SilTV**! Acest ghid descrie fluxul recomandat pentru raportarea bug-urilor, propunerea de funcționalități și trimiterea de Pull Request-uri.

## Configurare locală

1. Fă Fork la repository și clonează proiectul:
   ```bash
   git clone https://github.com/blgtsc1/siltv.git
   cd siltv
   ```
2. Instalează dependențele (necesită Node.js 20+):
   ```bash
   npm install
   ```
3. Copiază fișierele exemplu de configurare și completează propriile credențiale locale:
   ```bash
   cp .env.example .env
   cp firebase-applet-config.example.json firebase-applet-config.json
   ```
4. Pornește serverul de dezvoltare:
   ```bash
   npm run dev
   ```

## Reguli înainte de Pull Request

- Rulează toate verificările locale și asigură-te că trec cu **0 erori**:
  ```bash
  npm run typecheck
  npm run lint
  npm run build
  ```
- **Nu comite niciodată** chei API reale (`AIza...`, Stripe, SMTP, VAPID, Firebase service accounts), fișiere `.env*`, baze de date runtime (`data/`, `uploads/`, `.siltv-*.json`) sau date personale (email-uri, numere de telefon, IP-uri reale).
- Respectă scopul legal al proiectului: SilTV este exclusiv un player multimedia; nu include în cod streamuri comerciale sau liste cu conținut protejat prin drepturi de autor.
- Folosește mesaje de commit clare și descriptive (de ex. `feat:`, `fix:`, `security:`, `docs:`).

## Raportarea problemelor

- Pentru bug-uri ne-critice și propuneri de funcționalități, deschide un **GitHub Issue** cu pași de reproducere și versiunea browserului / dispozitivului (Desktop, Mobil, Samsung Tizen, Android TV).
- Pentru vulnerabilități de securitate, urmează instrucțiunile din [`SECURITY.md`](./SECURITY.md).
