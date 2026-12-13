# Specificație de Securitate Firestore — SilTV

## 1. Invarianți de Date
1. Un utilizator își poate citi și crea doar propriul document `/users/{uid}`, cu `status: "pending"` și `role: "user"` (cu excepția administratorului inițial verificat).
2. Un utilizator nu își poate modifica niciodată `status`, `role`, `note`, `expiresAt`, `maxLists`, `maxProfiles` sau `forceLogoutAt`. Doar un administrator verificat poate face acest lucru.
3. Nicio listare publică a colecției `/users` nu este permisă; doar administratorii pot lista utilizatorii (izolare PII).
4. Subcolecțiile utilizatorului (`profiles`, `sources`, `favorites`, `watchProgress`, `preferences`) sunt izolate strict la `request.auth.uid == userId` și necesită cont verificat.
5. Colecțiile de configurare (`/config`, `/configPages`, `/defaultChannels`, `/defaultCategories`, `/defaultEpgSources`) pot fi modificate doar de administratori, cu validare de schemă și dimensiuni maxime.
6. Secretele serverului (`/serverSecrets`) sunt complet inaccesibile din client SDK (`allow read, write: if false`).
7. Jurnalele de audit (`/auditLogs`) și istoricul de versiuni (`/configVersions`) pot fi create/citite doar de administratori și nu pot fi modificate de utilizatori obișnuiți.

## 2. "Dirty Dozen" Payloads (Teste Adversariale)
1. **Self-Approval on Create**: `{ uid: "u1", email: "a@b.com", status: "approved", role: "user", emailVerified: true }` -> `PERMISSION_DENIED`.
2. **Self-Admin Role on Create**: `{ uid: "u1", email: "a@b.com", status: "pending", role: "admin", emailVerified: true }` -> `PERMISSION_DENIED`.
3. **Status Escalation on Update**: User updates own `/users/u1` with `{ status: "approved" }` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection**: User creates `/users/u1` with extra key `isSuperAdmin: true` -> `PERMISSION_DENIED`.
5. **Email Spoofing Admin**: Unverified token (`email_verified: false`) with email matching admin tries to write `/config/branding` -> `PERMISSION_DENIED`.
6. **PII Leak via Get**: User `u2` tries `get(/users/u1)` -> `PERMISSION_DENIED`.
7. **PII Leak via List**: User `u2` tries `list(/users)` -> `PERMISSION_DENIED`.
8. **Cross-Tenant Source Hijack**: User `u2` tries to write `/users/u1/sources/s1` -> `PERMISSION_DENIED`.
9. **Resource Exhaustion (ID Poisoning)**: Document ID > 128 chars or containing `/` or spaces -> `PERMISSION_DENIED`.
10. **Non-Admin Config Tampering**: Approved user tries to write `/config/features` -> `PERMISSION_DENIED`.
11. **Server Secrets Exfiltration**: Any client tries `get(/serverSecrets/turnstile)` -> `PERMISSION_DENIED`.
12. **Audit Log Tampering**: Non-admin tries to write `/auditLogs/log1` or admin tries to overwrite existing audit log -> `PERMISSION_DENIED`.
