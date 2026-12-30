import * as _ytHttp from 'http';
import * as _ytHttps from 'https';
import { spawn as _ytSpawn } from 'child_process';
import { createHash as _ytCreateHash } from 'crypto';
import * as _ytFs from 'fs';
import * as _ytPath from 'path';
import 'dotenv/config';
import { execFile as _ipBlockExecFile } from 'child_process';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import dns from 'node:dns/promises';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';
import * as webpush from 'web-push';
import admin from 'firebase-admin';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import { createPublicCache } from './server/publicCache.js';
import { applySecurityHeaders, isValidAdminSecret as checkAdminSecretHeader } from './server/security.js';
import { createSeoManager } from './server/seo.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getCliArg(name) {
  const idx = process.argv.indexOf(name);
  if (idx !== -1 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--')) {
    return process.argv[idx + 1];
  }
  const prefix = `${name}=`;
  const eqArg = process.argv.find((a) => a.startsWith(prefix));
  return eqArg ? eqArg.slice(prefix.length) : undefined;
}

const PORT = Number(getCliArg('--port') || process.env.PORT || 3000);
const HOST = getCliArg('--host') || process.env.HOST || '0.0.0.0';
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const ADMIN_API_SECRET = (process.env.ADMIN_API_SECRET || '').trim();
const IS_DEV = process.argv.includes('--dev');

// Load Firebase Applet Config
let appletConfig = {};
try {
  const cfgPath = path.join(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    appletConfig = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  }
} catch (err) {
  console.warn('Nu s-a putut citi firebase-applet-config.json:', err.message);
}

const FIREBASE_PROJECT_ID = process.env.VITE_FIREBASE_PROJECT_ID || appletConfig.projectId || '';
const FIREBASE_WEB_API_KEY = process.env.VITE_FIREBASE_API_KEY || appletConfig.apiKey || '';
const FIRESTORE_DB_ID =
  process.env.VITE_FIRESTORE_DATABASE_ID ||
  process.env.FIRESTORE_DATABASE_ID ||
  appletConfig.firestoreDatabaseId ||
  '(default)';

// Initialize Firebase Admin
let adminApp;
let hasServiceAccount = false;
try {
  const saEnv = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (saEnv) {
    let saObj = null;
    if (saEnv.trim().startsWith('{')) {
      saObj = JSON.parse(saEnv);
    } else if (fs.existsSync(saEnv)) {
      saObj = JSON.parse(fs.readFileSync(saEnv, 'utf8'));
    }
    if (saObj) {
      adminApp = admin.initializeApp({
        credential: admin.credential.cert(saObj),
        projectId: FIREBASE_PROJECT_ID,
      });
      hasServiceAccount = true;
    }
  }
  if (!adminApp) {
    adminApp = admin.initializeApp({ projectId: FIREBASE_PROJECT_ID });
  }
} catch (err) {
  console.error('Eroare inițializare Firebase Admin:', err.message);
}

const adminDb = adminApp
  ? FIRESTORE_DB_ID && FIRESTORE_DB_ID !== '(default)'
    ? getAdminFirestore(adminApp, FIRESTORE_DB_ID)
    : getAdminFirestore(adminApp)
  : null;

// Runtime server secrets (never exposed to browser)
const SECRETS_FILE_PATH = path.join(__dirname, '.siltv-secrets.json');
const runtimeSecrets = {
  turnstileSecretKey: process.env.TURNSTILE_SECRET_KEY || '',
  smtpHost: process.env.SMTP_HOST || 'mail.siltv.eu',
  smtpPort: Number(process.env.SMTP_PORT || 465),
  smtpSecure:
    process.env.SMTP_SECURE !== undefined
      ? process.env.SMTP_SECURE === 'true'
      : Number(process.env.SMTP_PORT || 465) === 465,
  smtpUser: process.env.SMTP_USER || 'admin@siltv.eu',
  smtpPass: process.env.SMTP_PASS || '',
  smtpFrom: process.env.SMTP_FROM || 'SilTV <admin@siltv.eu>',
};

async function loadRuntimeSecrets() {
  try {
    if (fs.existsSync(SECRETS_FILE_PATH)) {
      const saved = JSON.parse(fs.readFileSync(SECRETS_FILE_PATH, 'utf8'));
      if (saved && typeof saved === 'object') {
        if (typeof saved.turnstileSecretKey === 'string' && saved.turnstileSecretKey) {
          runtimeSecrets.turnstileSecretKey = saved.turnstileSecretKey;
        }
        if (typeof saved.smtpHost === 'string' && saved.smtpHost) runtimeSecrets.smtpHost = saved.smtpHost;
        if (saved.smtpPort) runtimeSecrets.smtpPort = Number(saved.smtpPort) || 587;
        if (typeof saved.smtpSecure === 'boolean') runtimeSecrets.smtpSecure = saved.smtpSecure;
        if (typeof saved.smtpUser === 'string' && saved.smtpUser) runtimeSecrets.smtpUser = saved.smtpUser;
        if (typeof saved.smtpPass === 'string' && saved.smtpPass) runtimeSecrets.smtpPass = saved.smtpPass;
        if (typeof saved.smtpFrom === 'string' && saved.smtpFrom) runtimeSecrets.smtpFrom = saved.smtpFrom;
      }
    }
  } catch (err) {
    console.warn('Nu s-au putut încărca secretele locale:', err.message);
  }

  if (hasServiceAccount && adminDb) {
    try {
      const snap = await adminDb.doc('serverSecrets/runtime').get();
      if (snap.exists) {
        const data = snap.data() || {};
        if (typeof data.turnstileSecretKey === 'string' && data.turnstileSecretKey) {
          runtimeSecrets.turnstileSecretKey = data.turnstileSecretKey;
        }
        if (typeof data.smtpHost === 'string' && data.smtpHost) runtimeSecrets.smtpHost = data.smtpHost;
        if (data.smtpPort) runtimeSecrets.smtpPort = Number(data.smtpPort) || 587;
        if (typeof data.smtpSecure === 'boolean') runtimeSecrets.smtpSecure = data.smtpSecure;
        if (typeof data.smtpUser === 'string' && data.smtpUser) runtimeSecrets.smtpUser = data.smtpUser;
        if (typeof data.smtpPass === 'string' && data.smtpPass) runtimeSecrets.smtpPass = data.smtpPass;
        if (typeof data.smtpFrom === 'string' && data.smtpFrom) runtimeSecrets.smtpFrom = data.smtpFrom;
      }
    } catch (err) {
      console.warn('Nu s-au putut încărca secretele din Firestore:', err.message);
    }
  }
}

async function persistRuntimeSecrets() {
  try {
    fs.writeFileSync(
      SECRETS_FILE_PATH,
      JSON.stringify(
        {
          turnstileSecretKey: runtimeSecrets.turnstileSecretKey,
          smtpHost: runtimeSecrets.smtpHost,
          smtpPort: runtimeSecrets.smtpPort,
          smtpSecure: runtimeSecrets.smtpSecure,
          smtpUser: runtimeSecrets.smtpUser,
          smtpPass: runtimeSecrets.smtpPass,
          smtpFrom: runtimeSecrets.smtpFrom,
          updatedAt: Date.now(),
        },
        null,
        2
      ),
      { mode: 0o600 }
    );
  } catch (err) {
    console.warn('Nu s-au putut salva secretele locale:', err.message);
  }

  if (hasServiceAccount && adminDb) {
    await adminDb.doc('serverSecrets/runtime').set(
      {
        hasTurnstileSecret: Boolean(runtimeSecrets.turnstileSecretKey),
        turnstileSecretKey: runtimeSecrets.turnstileSecretKey,
        smtpHost: runtimeSecrets.smtpHost,
        smtpPort: runtimeSecrets.smtpPort,
        smtpSecure: runtimeSecrets.smtpSecure,
        smtpUser: runtimeSecrets.smtpUser,
        smtpPass: runtimeSecrets.smtpPass,
        smtpFrom: runtimeSecrets.smtpFrom,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }
}

function isAllowedSmtpHost(host) {
  const cleaned = String(host || '').trim().toLowerCase();
  if (!cleaned || cleaned.length > 253) return false;
  if (/[\s\r\n/\\:@]/.test(cleaned)) return false;
  if (
    cleaned === 'localhost' ||
    cleaned === '::1' ||
    cleaned.endsWith('.local') ||
    cleaned.endsWith('.internal') ||
    /^127\./.test(cleaned) ||
    /^10\./.test(cleaned) ||
    /^192\.168\./.test(cleaned) ||
    /^169\.254\./.test(cleaned) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(cleaned) ||
    /^0\./.test(cleaned)
  ) {
    return false;
  }
  return /^[a-z0-9.-]+$/.test(cleaned) && cleaned.includes('.');
}

function sanitizeHeaderValue(val) {
  return String(val || '').replace(/[\r\n]+/g, ' ').trim();
}

function escapeHtml(val) {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeHttpsUrl(raw) {
  try {
    const parsed = new URL(String(raw || '').trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '::1' ||
      host.endsWith('.local') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function buildSystemEmailHtml({ title, badgeText = 'Notificare SilTV', bodyText = '', actionLabel = '', actionUrl = '' }) {
  const safeTitle = escapeHtml(title);
  const safeBadge = escapeHtml(badgeText);
  const paragraphs = String(bodyText || '')
    .split(/\r?\n\r?\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map(
      (block) =>
        `<p style="margin:0 0 14px;font-size:15px;line-height:1.65;color:#cbd5e1;">${escapeHtml(block).replace(/\r?\n/g, '<br/>')}</p>`
    )
    .join('');

  const safeActionUrl = isSafeHttpsUrl(actionUrl) ? actionUrl.trim() : '';
  const actionButton =
    safeActionUrl && actionLabel
      ? `<div style="margin:24px 0 8px;"><a href="${escapeHtml(safeActionUrl)}" style="display:inline-block;padding:12px 24px;border-radius:10px;background:#38BDF8;color:#090C12;font-weight:700;font-size:14px;text-decoration:none;">${escapeHtml(actionLabel)}</a></div>`
      : '';

  return `<!DOCTYPE html>
<html lang="ro">
<head><meta charset="utf-8" /><title>${safeTitle}</title></head>
<body style="margin:0;padding:24px;background:#090C12;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#f8fafc;">
  <div style="max-width:580px;margin:0 auto;background:#0D111A;border:1px solid rgba(255,255,255,0.1);border-radius:16px;overflow:hidden;">
    <div style="padding:20px 28px;background:#111622;border-bottom:1px solid rgba(255,255,255,0.08);">
      <span style="display:inline-block;padding:4px 10px;border-radius:6px;background:rgba(56,189,248,0.15);color:#38BDF8;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">${safeBadge}</span>
      <h1 style="margin:10px 0 0;font-size:20px;line-height:1.3;color:#ffffff;">${safeTitle}</h1>
    </div>
    <div style="padding:26px 28px;">
      ${paragraphs}
      ${actionButton}
    </div>
    <div style="padding:16px 28px;background:#0B0F17;border-top:1px solid rgba(255,255,255,0.08);font-size:12px;color:#64748b;">
      SilTV &middot; Mesaj trimis automat prin serverul de mesagerie SilTV (mail.siltv.eu).
    </div>
  </div>
</body>
</html>`;
}

async function sendSmtpEmail({ to, subject, text, html }) {
  if (!runtimeSecrets.smtpHost) {
    throw new Error('Serverul SMTP nu este configurat.');
  }
  if (!isAllowedSmtpHost(runtimeSecrets.smtpHost)) {
    throw new Error('Adresa serverului SMTP este invalidă.');
  }
  if (runtimeSecrets.smtpUser && !runtimeSecrets.smtpPass) {
    throw new Error(
      'Parola SMTP (SMTP_PASS) nu este configurată încă. Introdu parola în Panou Admin → Email și SMTP sau în variabilele de mediu ale serverului.'
    );
  }
  const port = Number(runtimeSecrets.smtpPort) || 465;
  const secure = port === 465 ? true : Boolean(runtimeSecrets.smtpSecure);
  const transporter = nodemailer.createTransport({
    host: runtimeSecrets.smtpHost,
    port,
    secure,
    auth: runtimeSecrets.smtpUser
      ? { user: runtimeSecrets.smtpUser, pass: runtimeSecrets.smtpPass || '' }
      : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  const fromAddr = sanitizeHeaderValue(
    runtimeSecrets.smtpFrom || runtimeSecrets.smtpUser || 'SilTV <admin@siltv.eu>'
  );
  const safeTo = sanitizeHeaderValue(to);
  const safeSubject = sanitizeHeaderValue(subject);
  const plainText = String(text || '');
  return transporter.sendMail({
    from: fromAddr,
    to: safeTo,
    subject: safeSubject,
    text: plainText,
    html: html || buildSystemEmailHtml({ title: safeSubject, bodyText: plainText }),
  });
}

// Runtime metrics & Visit Analytics
const ANALYTICS_FILE_PATH = path.join(__dirname, '.siltv-analytics.json');
const ANALYTICS_FALLBACK_PATH = path.join(os.tmpdir(), 'siltv-analytics.json');
let activeAnalyticsFilePath = ANALYTICS_FILE_PATH;
const metrics = {
  proxyRequestsTotal: 0,
  proxyBlockedTotal: 0,
  proxyErrorsTotal: 0,
  activeUsersMap: new Map(), // uid -> lastSeenMs
};
const activeVisitorsMap = new Map(); // visitorKey -> live viewer info

let analyticsState = {
  totalVisits: 0,
  daily: {},
  hourly: {},
  pages: {},
  devices: {},
  browsers: {},
  oses: {},
  referrers: {},
  userStats: {},
  visitorSessions: {},
  recentVisits: [],
};
let analyticsFlushTimer = null;

function createEmptyAnalyticsState() {
  return {
    totalVisits: 0,
    daily: {},
    hourly: {},
    pages: {},
    devices: {},
    browsers: {},
    oses: {},
    referrers: {},
    userStats: {},
    visitorSessions: {},
    recentVisits: [],
  };
}

function extractClientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  const xRealIp = req.headers['x-real-ip'];
  let raw =
    typeof xff === 'string' && xff.trim()
      ? xff.split(',')[0].trim()
      : typeof xRealIp === 'string' && xRealIp.trim()
      ? xRealIp.trim()
      : String(req.ip || req.socket?.remoteAddress || 'unknown').trim();
  if (raw.startsWith('::ffff:')) raw = raw.slice(7);
  if (raw === '::1') raw = '127.0.0.1';
  return raw.slice(0, 64) || 'unknown';
}

function pruneAnalyticsState() {
  const now = Date.now();
  const cutoffDaily = new Date(now - 60 * 86400_000).toISOString().slice(0, 10);
  for (const dayKey of Object.keys(analyticsState.daily)) {
    if (dayKey < cutoffDaily) delete analyticsState.daily[dayKey];
  }
  if (!analyticsState.visitorSessions || typeof analyticsState.visitorSessions !== 'object') {
    analyticsState.visitorSessions = {};
  }
  const sessionEntries = Object.entries(analyticsState.visitorSessions);
  if (sessionEntries.length > 250) {
    sessionEntries.sort((a, b) => Number(b[1]?.lastSeenAt || 0) - Number(a[1]?.lastSeenAt || 0));
    analyticsState.visitorSessions = Object.fromEntries(sessionEntries.slice(0, 250));
  }
  const cutoffHourKey = new Date(now - 48 * 3600_000).toISOString().slice(0, 13);
  for (const hk of Object.keys(analyticsState.hourly)) {
    if (hk < cutoffHourKey) delete analyticsState.hourly[hk];
  }
}

function loadAnalyticsState() {
  try {
    const targetPath = fs.existsSync(ANALYTICS_FILE_PATH)
      ? ANALYTICS_FILE_PATH
      : fs.existsSync(ANALYTICS_FALLBACK_PATH)
      ? ANALYTICS_FALLBACK_PATH
      : null;
    if (!targetPath) return;
    activeAnalyticsFilePath = targetPath;
    const raw = JSON.parse(fs.readFileSync(targetPath, 'utf8'));
    if (raw && typeof raw === 'object') {
      analyticsState = {
        ...createEmptyAnalyticsState(),
        ...raw,
        daily: raw.daily && typeof raw.daily === 'object' ? raw.daily : {},
        hourly: raw.hourly && typeof raw.hourly === 'object' ? raw.hourly : {},
        pages: raw.pages && typeof raw.pages === 'object' ? raw.pages : {},
        devices: raw.devices && typeof raw.devices === 'object' ? raw.devices : {},
        browsers: raw.browsers && typeof raw.browsers === 'object' ? raw.browsers : {},
        oses: raw.oses && typeof raw.oses === 'object' ? raw.oses : {},
        referrers: raw.referrers && typeof raw.referrers === 'object' ? raw.referrers : {},
        userStats: raw.userStats && typeof raw.userStats === 'object' ? raw.userStats : {},
        visitorSessions:
          raw.visitorSessions && typeof raw.visitorSessions === 'object' ? raw.visitorSessions : {},
        recentVisits: Array.isArray(raw.recentVisits) ? raw.recentVisits.slice(0, 200) : [],
      };
      pruneAnalyticsState();
    }
  } catch (err) {
    console.warn('Nu s-au putut încărca statisticile de vizite:', err.message);
  }
}

function flushAnalyticsNow() {
  pruneAnalyticsState();
  const serialized = JSON.stringify(analyticsState);
  try {
    fs.writeFileSync(activeAnalyticsFilePath, serialized, { mode: 0o600 });
  } catch {
    try {
      activeAnalyticsFilePath = ANALYTICS_FALLBACK_PATH;
      fs.writeFileSync(activeAnalyticsFilePath, serialized, { mode: 0o600 });
    } catch (err) {
      console.warn('Nu s-au putut salva statisticile de vizite:', err.message);
    }
  }
}

function scheduleAnalyticsFlush() {
  if (analyticsFlushTimer) return;
  analyticsFlushTimer = setTimeout(() => {
    analyticsFlushTimer = null;
    flushAnalyticsNow();
  }, 5000);
}

function parseUserAgentInfo(uaRaw) {
  const ua = String(uaRaw || '');
  const lower = ua.toLowerCase();

  let device = 'Desktop';
  if (/smart-tv|smarttv|tizen|webos|hbbtv|bravia|appletv|roku|crkey|aft[a-z]/i.test(lower)) {
    device = 'Smart TV';
  } else if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/i.test(lower)) {
    device = 'Tabletă';
  } else if (/mobile|iphone|ipod|android.*mobile|windows phone|blackberry/i.test(lower)) {
    device = 'Mobil';
  }

  let browser = 'Altele';
  if (lower.includes('edg/') || lower.includes('edge/')) browser = 'Edge';
  else if (lower.includes('opr/') || lower.includes('opera')) browser = 'Opera';
  else if (lower.includes('firefox/') || lower.includes('fxios/')) browser = 'Firefox';
  else if (lower.includes('chrome/') || lower.includes('crios/')) browser = 'Chrome';
  else if (lower.includes('safari/')) browser = 'Safari';

  let os = 'Altele';
  if (lower.includes('windows')) os = 'Windows';
  else if (lower.includes('android')) os = 'Android';
  else if (/iphone|ipad|ipod|cpu os|iphone os/.test(lower)) os = 'iOS';
  else if (lower.includes('mac os x') || lower.includes('macintosh')) os = 'macOS';
  else if (lower.includes('linux')) os = 'Linux';

  return { device, browser, os };
}

// Sliding-window rate limiters
const proxyRateMap = new Map(); // uid -> number[]
const authRateMap = new Map();  // ip -> number[]
const analyticsRateMap = new Map(); // ip -> number[]

function checkRateLimit(map, key, maxPerWindow, windowMs) {
  const now = Date.now();
  if (map.size > 2000) {
    for (const [k, timestamps] of map) {
      if (!timestamps.length || now - timestamps[timestamps.length - 1] >= windowMs) {
        map.delete(k);
      }
    }
  }
  const list = (map.get(key) || []).filter((t) => now - t < windowMs);
  if (list.length >= maxPerWindow) {
    map.set(key, list);
    return false;
  }
  list.push(now);
  map.set(key, list);
  return true;
}

// Sanitize URL before logging (strip password/token/st/userinfo)
function redactUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.username || u.password) {
      u.username = '***';
      u.password = '***';
    }
    for (const k of ['password', 'pass', 'token', 'key', 'st', 'secret']) {
      if (u.searchParams.has(k)) u.searchParams.set(k, '***');
    }
    return u.toString();
  } catch {
    return '[URL invalid]';
  }
}

// --- Firestore REST Fallback Helpers (used when FIREBASE_SERVICE_ACCOUNT is absent in preview) ---
function toFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (val instanceof Date) return { timestampValue: val.toISOString() };
  if (Array.isArray(val)) return { arrayValue: { values: val.map(toFirestoreValue) } };
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function fromFirestoreValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('stringValue' in v) return v.stringValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFirestoreValue);
  if ('mapValue' in v) {
    const obj = {};
    for (const [k, fv] of Object.entries(v.mapValue.fields || {})) {
      obj[k] = fromFirestoreValue(fv);
    }
    return obj;
  }
  return null;
}

function fromFirestoreDoc(docJson) {
  if (!docJson || !docJson.fields) return null;
  const obj = {};
  for (const [k, v] of Object.entries(docJson.fields)) {
    obj[k] = fromFirestoreValue(v);
  }
  return obj;
}

function firestoreRestBase() {
  return `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DB_ID}/documents`;
}

async function fsGetDoc(docPath, bearerToken) {
  if (hasServiceAccount && adminDb) {
    const snap = await adminDb.doc(docPath).get();
    return snap.exists ? snap.data() : null;
  }
  try {
    const headers = {};
    if (bearerToken) headers['Authorization'] = `Bearer ${bearerToken}`;
    const res = await fetch(`${firestoreRestBase()}/${docPath}`, { headers });
    if (res.status === 404) return null;
    if (!res.ok) return null;
    const json = await res.json();
    return fromFirestoreDoc(json);
  } catch {
    return null;
  }
}

async function fsSetDoc(docPath, data, bearerToken, merge = true) {
  if (hasServiceAccount && adminDb) {
    const payload = { ...data };
    if (payload.createdAt === '__SERVER_TIME__') payload.createdAt = admin.firestore.FieldValue.serverTimestamp();
    if (payload.updatedAt === '__SERVER_TIME__') payload.updatedAt = admin.firestore.FieldValue.serverTimestamp();
    await adminDb.doc(docPath).set(payload, { merge });
    return;
  }
  const fields = {};
  const nowIso = new Date().toISOString();
  for (const [k, v] of Object.entries(data)) {
    if (v === '__SERVER_TIME__') {
      fields[k] = { timestampValue: nowIso };
    } else if (v !== undefined) {
      fields[k] = toFirestoreValue(v);
    }
  }
  const url = new URL(`${firestoreRestBase()}/${docPath}`);
  if (merge) {
    for (const k of Object.keys(fields)) {
      url.searchParams.append('updateMask.fieldPaths', k);
    }
  }
  const res = await fetch(url.toString(), {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...(bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}),
    },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Firestore REST error (${res.status}): ${errText.slice(0, 200)}`);
  }
}

async function fsDeleteDoc(docPath, bearerToken) {
  if (hasServiceAccount && adminDb) {
    await adminDb.doc(docPath).delete();
    return;
  }
  const res = await fetch(`${firestoreRestBase()}/${docPath}`, {
    method: 'DELETE',
    headers: bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {},
  });
  if (!res.ok && res.status !== 404) {
    throw new Error(`Firestore delete error (${res.status})`);
  }
}

async function fsListCollection(colPath, bearerToken, pageSize = 200) {
  if (hasServiceAccount && adminDb) {
    const snap = await adminDb.collection(colPath).limit(pageSize).get();
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }
  try {
    const res = await fetch(`${firestoreRestBase()}/${colPath}?pageSize=${pageSize}`, {
      headers: bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {},
    });
    if (!res.ok) return [];
    const json = await res.json();
    return (json.documents || []).map((d) => {
      const parts = String(d.name || '').split('/');
      return { id: parts[parts.length - 1], ...fromFirestoreDoc(d) };
    });
  } catch {
    return [];
  }
}

// --- SSRF Validation ---
function isPrivateIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b, c] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a >= 224) return true; // Multicast & Reserved
  return false;
}

function isPrivateIp(ip) {
  const normalized = ip.toLowerCase().trim();
  if (net.isIPv4(normalized)) return isPrivateIpv4(normalized);
  if (net.isIPv6(normalized)) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('::ffff:')) {
      const mapped = normalized.slice(7);
      if (net.isIPv4(mapped)) return isPrivateIpv4(mapped);
    }
    // fc00::/7 (Unique local fc/fd), fe80::/10 (Link-local), ff00::/8 (Multicast)
    if (/^(fc|fd|fe8|fe9|fea|feb|ff)/i.test(normalized)) return true;
    return false;
  }
  return true;
}

async function validateSafeUrl(rawUrl, limitsCfg = {}) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('URL invalid.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Sunt permise doar protocoalele http și https.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Accesul către adrese locale sau interne este blocat.');
  }

  // Domain rules from admin config
  const blockedDomains = Array.isArray(limitsCfg.proxyBlockedDomains) ? limitsCfg.proxyBlockedDomains : [];
  for (const bd of blockedDomains) {
    const clean = String(bd || '').trim().toLowerCase();
    if (clean && (hostname === clean || hostname.endsWith(`.${clean}`))) {
      throw new Error('Domeniul este blocat de administrator.');
    }
  }
  const allowedDomains = Array.isArray(limitsCfg.proxyAllowedDomains)
    ? limitsCfg.proxyAllowedDomains.map((d) => String(d || '').trim().toLowerCase()).filter(Boolean)
    : [];
  if (allowedDomains.length > 0) {
    const isAllowed = allowedDomains.some((ad) => hostname === ad || hostname.endsWith(`.${ad}`));
    if (!isAllowed) {
      throw new Error('Domeniul nu se află pe lista de domenii permise.');
    }
  }

  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new Error('Accesul către adrese IP private este blocat (SSRF).');
    }
    return parsed;
  }

  const now = Date.now();
  const cachedDns = dnsValidationCache.get(hostname);
  let resolved;
  if (cachedDns && now < cachedDns.expiresAt) {
    resolved = cachedDns.entries;
  } else {
    resolved = await dns.lookup(hostname, { all: true }).catch(() => []);
    if (resolved && resolved.length > 0) {
      if (dnsValidationCache.size > 500) dnsValidationCache.clear();
      dnsValidationCache.set(hostname, { entries: resolved, expiresAt: now + 60_000 });
    }
  }
  if (!resolved || resolved.length === 0) {
    throw new Error('Domeniul nu poate fi rezolvat DNS.');
  }
  for (const entry of resolved) {
    if (isPrivateIp(entry.address)) {
      throw new Error('Accesul către adrese IP private este blocat (SSRF).');
    }
  }
  return parsed;
}

async function fetchWithSafeRedirects(startUrl, options, limitsCfg, maxRedirects = 5) {
  let currentUrl = startUrl;
  const externalSignal = options?.signal || null;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (externalSignal?.aborted) {
      throw Object.assign(new Error('Cerere întreruptă de client.'), { name: 'AbortError' });
    }
    await validateSafeUrl(currentUrl, limitsCfg);
    const controller = new AbortController();
    const timeoutMs = Number(limitsCfg.proxyTimeoutMs || 15000);
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        clearTimeout(timer);
        throw Object.assign(new Error('Cerere întreruptă de client.'), { name: 'AbortError' });
      }
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
    try {
      const res = await fetch(currentUrl, {
        ...options,
        redirect: 'manual',
        signal: controller.signal,
      });
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const location = res.headers.get('location');
        if (!location) return { res, finalUrl: currentUrl };
        res.body?.cancel().catch(() => {});
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }
      return { res, finalUrl: currentUrl };
    } finally {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }
  throw new Error('Prea multe redirecturi (maxim 5).');
}

// --- Short-lived DNS, Google Certs & Token Verification Caches ---
const dnsValidationCache = new Map(); // hostname -> { entries, expiresAt }
const verifiedTokenCache = new Map(); // sha256(token) -> { decoded, isAdmin, expiresAt }
const invalidTokenCache = new Map(); // sha256(token) -> { message, expiresAt }
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let googleCertsCache = { certs: null, fetchedAt: 0, expiresAt: 0 };

async function getGoogleSecureTokenCerts(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && googleCertsCache.certs && now < googleCertsCache.expiresAt) {
    return googleCertsCache.certs;
  }
  const res = await fetch(GOOGLE_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Google certs HTTP ${res.status}`);
  }
  const certs = await res.json();
  const cc = res.headers.get('cache-control') || '';
  const match = cc.match(/max-age=(\d+)/i);
  const maxAgeSec = match ? Math.max(60, Math.min(21600, Number(match[1]))) : 3600;
  googleCertsCache = { certs, fetchedAt: now, expiresAt: now + maxAgeSec * 1000 };
  return certs;
}

function decodeBase64UrlJson(segment) {
  const jsonText = Buffer.from(segment, 'base64url').toString('utf8');
  return JSON.parse(jsonText);
}

async function verifyFirebaseJwtWithGoogleCerts(token) {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Format JWT invalid.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson(headerB64);
  const payload = decodeBase64UrlJson(payloadB64);

  if (!header || header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Antet JWT invalid.');
  }

  let certs = await getGoogleSecureTokenCerts(false);
  let certPem = certs?.[header.kid];
  if (!certPem && Date.now() - googleCertsCache.fetchedAt > 30_000) {
    certs = await getGoogleSecureTokenCerts(true);
    certPem = certs?.[header.kid];
  }
  if (!certPem) {
    throw new Error('Cheie publică Google necunoscută pentru token.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigValid = verifier.verify(certPem, Buffer.from(sigB64, 'base64url'));
  if (!sigValid) {
    throw new Error('Semnătură criptografică invalidă.');
  }

  const allowedProjects = Array.from(
    new Set([FIREBASE_PROJECT_ID, appletConfig.projectId].filter(Boolean))
  );
  if (!payload || typeof payload.aud !== 'string' || !allowedProjects.includes(payload.aud)) {
    throw new Error('Proiect (aud) neautorizat.');
  }
  if (payload.iss !== `https://securetoken.google.com/${payload.aud}`) {
    throw new Error('Emitent (iss) invalid.');
  }
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) {
    throw new Error('Subiect (sub) invalid.');
  }

  // Allow ±300s clock skew tolerance between VPS/container clock and Google auth servers
  const nowSec = Math.floor(Date.now() / 1000);
  const CLOCK_SKEW_SEC = 300;
  if (typeof payload.exp !== 'number' || payload.exp + CLOCK_SKEW_SEC <= nowSec) {
    throw new Error('Token expirat.');
  }
  if (typeof payload.iat !== 'number' || payload.iat - CLOCK_SKEW_SEC > nowSec) {
    throw new Error('Token emis în viitor (iat).');
  }
  if (typeof payload.auth_time === 'number' && payload.auth_time - CLOCK_SKEW_SEC > nowSec) {
    throw new Error('auth_time invalid.');
  }

  return {
    uid: payload.sub,
    email: String(payload.email || ''),
    email_verified: Boolean(payload.email_verified),
    name: String(payload.name || ''),
    exp: payload.exp,
  };
}

async function verifyFirebaseIdToken(token) {
  if (!token || typeof token !== 'string') {
    throw new Error('Token lipsă.');
  }
  const cacheKey = crypto.createHash('sha256').update(token).digest('hex');
  const now = Date.now();
  const cached = verifiedTokenCache.get(cacheKey);
  if (cached && now < cached.expiresAt) {
    return cached.decoded;
  }
  const negCached = invalidTokenCache.get(cacheKey);
  if (negCached && now < negCached.expiresAt) {
    throw new Error(negCached.message || 'Token invalid sau expirat.');
  }

  let decoded = null;
  let primaryErr = null;
  let isExpiredJwt = false;

  // Layer 1: Firebase Admin SDK verification
  if (adminApp) {
    try {
      decoded = await admin.auth().verifyIdToken(token);
    } catch (err) {
      primaryErr = err;
    }
  }

  // Layer 2: Direct RS256 verification against Google's official x509 public certificates
  // (handles minor VPS/container clock drift and project config mismatches cleanly)
  if (!decoded) {
    try {
      decoded = await verifyFirebaseJwtWithGoogleCerts(token);
    } catch (certErr) {
      if (certErr?.message === 'Token expirat.') isExpiredJwt = true;
      if (!primaryErr) primaryErr = certErr;
    }
  }

  // Layer 3: Fallback verification via Google Identity Toolkit REST API (skip if JWT is already expired)
  if (!decoded && !isExpiredJwt) {
    const apiKeys = Array.from(
      new Set([FIREBASE_WEB_API_KEY, appletConfig.apiKey].filter(Boolean))
    );
    const refererOrigin = appletConfig.authDomain
      ? `https://${appletConfig.authDomain}/`
      : FIREBASE_PROJECT_ID
      ? `https://${FIREBASE_PROJECT_ID}.firebaseapp.com/`
      : undefined;

    for (const apiKey of apiKeys) {
      try {
        const lookupRes = await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(refererOrigin ? { Referer: refererOrigin } : {}),
            },
            body: JSON.stringify({ idToken: token }),
          }
        );
        if (lookupRes.ok) {
          const data = await lookupRes.json();
          const u = Array.isArray(data?.users) ? data.users[0] : null;
          if (u && u.localId) {
            decoded = {
              uid: String(u.localId),
              email: String(u.email || ''),
              email_verified: Boolean(u.emailVerified),
              name: String(u.displayName || ''),
              exp: Math.floor(now / 1000) + 180,
            };
            break;
          }
        }
      } catch {
        // Try next key or fall through to throw primary error
      }
    }
  }

  if (!decoded) {
    const errMsg = primaryErr?.message || 'Token invalid.';
    if (invalidTokenCache.size > 500) invalidTokenCache.clear();
    invalidTokenCache.set(cacheKey, { message: errMsg, expiresAt: now + 60_000 });
    throw primaryErr || new Error('Token invalid.');
  }

  const tokenExpMs = decoded.exp ? Number(decoded.exp) * 1000 : now + 180_000;
  const cacheExp = Math.min(tokenExpMs - 10_000, now + 30 * 60_000);
  if (cacheExp > now) {
    if (verifiedTokenCache.size > 500) verifiedTokenCache.clear();
    verifiedTokenCache.set(cacheKey, { decoded, isAdmin: undefined, expiresAt: cacheExp });
  }
  return decoded;
}

// --- Persistent Public Bootstrap Cache (RAM + data/public-bootstrap-cache.json) ---
const publicCache = createPublicCache({
  dataDir: path.resolve(__dirname, 'data'),
  firebaseProjectId: FIREBASE_PROJECT_ID,
  hasServiceAccount,
  adminDb,
  firestoreRestBase,
  fromFirestoreDoc,
});

async function getServerConfigs(_bearerToken) {
  try {
    const snap = await publicCache.getSnapshot();
    const cfg = snap?.data?.config || {};
    return {
      limits: cfg.limits || {},
      features: cfg.features || {},
      authPublic: cfg.authPublic || {},
      fetchedAt: snap?.fetchedAt || 0,
    };
  } catch {
    return { limits: {}, features: {}, authPublic: {}, fetchedAt: 0 };
  }
}

// --- Auth & RBAC Middlewares ---
function isValidAdminSecret(req) {
  return checkAdminSecretHeader(req, ADMIN_API_SECRET);
}

function extractToken(req) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) return authHeader.slice(7).trim();
  if (typeof req.query.st === 'string' && req.query.st.trim()) return req.query.st.trim();
  return null;
}

async function requireAuth(req, res, next) {
  if (isValidAdminSecret(req)) {
    req.user = {
      uid: 'system-cron',
      email: ADMIN_EMAIL || 'admin@siltv.eu',
      email_verified: true,
      name: 'System Automation',
    };
    req.idToken = null;
    req.isAdminUser = true;
    req.isAdminSecretAuth = true;
    return next();
  }
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Autentificare necesară.', code: 'UNAUTHENTICATED' });
  }
  try {
    const decoded = await verifyFirebaseIdToken(token);
    req.user = decoded;
    req.idToken = token;
    metrics.activeUsersMap.set(decoded.uid, Date.now());
    next();
  } catch (err) {
    console.warn('requireAuth failed:', err?.code || err?.message || err);
    return res.status(401).json({
      error: 'Token de autentificare invalid sau expirat.',
      code: 'INVALID_TOKEN',
    });
  }
}

async function isCallerAdmin(req) {
  if (req.isAdminSecretAuth && req.isAdminUser) return true;
  if (!req.user) return false;
  const email = (req.user.email || '').toLowerCase();
  if (ADMIN_EMAIL && email && email === ADMIN_EMAIL) return true;

  const cacheKey = req.idToken ? crypto.createHash('sha256').update(req.idToken).digest('hex') : null;
  const cached = cacheKey ? verifiedTokenCache.get(cacheKey) : null;
  if (cached && typeof cached.isAdmin === 'boolean' && Date.now() < cached.expiresAt) {
    return cached.isAdmin;
  }

  let ok = false;
  const adminDoc = await fsGetDoc(`admins/${req.user.uid}`, req.idToken);
  if (adminDoc) {
    ok = true;
  } else {
    const userDoc = await fsGetDoc(`users/${req.user.uid}`, req.idToken);
    if (userDoc && userDoc.role === 'admin' && userDoc.status === 'approved') {
      ok = true;
    }
  }
  if (cached) cached.isAdmin = ok;
  return ok;
}

const _proxyAuthCache = new Map();
const _proxyShortToFull = new Map();
const _proxyFullToShort = new Map();

function getShortProxyToken(fullToken) {
  if (!fullToken) return '';
  const now = Date.now();
  const existing = _proxyFullToShort.get(fullToken);
  if (existing && existing.exp > now) return existing.key;
  const key = 's_' + Math.random().toString(36).slice(2, 10) + now.toString(36).slice(-6);
  const exp = now + 2 * 60 * 60_000;
  _proxyShortToFull.set(key, { token: fullToken, exp });
  _proxyFullToShort.set(fullToken, { key, exp });
  if (_proxyShortToFull.size > 2000) {
    for (const [k, v] of _proxyShortToFull) if (v.exp <= now) _proxyShortToFull.delete(k);
    for (const [k, v] of _proxyFullToShort) if (v.exp <= now) _proxyFullToShort.delete(k);
  }
  return key;
}

function resolveProxyTokenAlias(rawToken) {
  if (!rawToken) return null;
  if (rawToken.startsWith('s_')) {
    const hit = _proxyShortToFull.get(rawToken);
    return hit && hit.exp > Date.now() ? hit.token : null;
  }
  return rawToken;
}

async function requirePlayerAccess(req, res, next) {
  const token = resolveProxyTokenAlias(extractToken(req));
  if (token) {
    const now = Date.now();
    const cached = _proxyAuthCache.get(token);
    if (cached && cached.exp > now) {
      req.user = cached.decoded;
      req.idToken = token;
      req.isAdminUser = cached.isAdmin;
      req.rateKey = cached.decoded.uid;
      metrics.activeUsersMap.set(cached.decoded.uid, now);
      return next();
    }
    try {
      const decoded = await verifyFirebaseIdToken(token);
      req.user = decoded;
      req.idToken = token;
      req.isAdminUser = await isCallerAdmin(req);
      req.rateKey = decoded.uid;
      metrics.activeUsersMap.set(decoded.uid, now);
      const tokenExpMs = decoded.exp ? decoded.exp * 1000 : now + 30 * 60_000;
      _proxyAuthCache.set(token, {
        decoded,
        isAdmin: req.isAdminUser,
        exp: Math.min(now + 30 * 60_000, Math.max(now + 30_000, tokenExpMs - 10_000)),
      });
      if (_proxyAuthCache.size > 2000) {
        for (const [k, v] of _proxyAuthCache) if (v.exp <= now) _proxyAuthCache.delete(k);
      }
      return next();
    } catch {
      // Invalid/expired optional token falls back to rate-limited guest access
    }
  }
  req.user = null;
  req.idToken = null;
  req.isAdminUser = false;
  req.rateKey = `ip:${extractClientIp(req)}`;
  return next();
}

async function requireAdmin(req, res, next) {
  try {
    const ok = await isCallerAdmin(req);
    if (!ok) {
      return res.status(403).json({
        error: 'Acces interzis. Această resursă necesită drepturi de administrator.',
        code: 'FORBIDDEN_ADMIN',
      });
    }
    req.isAdminUser = true;
    next();
  } catch {
    return res.status(403).json({ error: 'Acces interzis.' });
  }
}

// --- M3U8 Rewriter ---
function rewriteM3u8Manifest(manifestText, baseUrl, stToken) {
  const shortSt = stToken ? getShortProxyToken(stToken) : '';
  const wrapUrl = (rawTarget) => {
    try {
      const abs = new URL(rawTarget.trim(), baseUrl).toString();
      const params = new URLSearchParams({ url: abs });
      if (shortSt) params.set('st', shortSt);
      return `/api/proxy?${params.toString()}`;
    } catch {
      return rawTarget;
    }
  };

  return manifestText
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        // Rewrite URI="..." attributes inside #EXT-X-KEY, #EXT-X-MAP, #EXT-X-MEDIA, etc.
        return line.replace(/URI="([^"]+)"/gi, (_, uriVal) => `URI="${wrapUrl(uriVal)}"`);
      }
      return wrapUrl(trimmed);
    })
    .join('\n');
}

// --- Express App ---
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);
app.use(applySecurityHeaders);
const jsonParserDefault = express.json({ limit: '2mb' });
const jsonParserSubtitle = express.json({ limit: '6mb' });
const jsonParserSync = express.json({ limit: '25mb' });
app.use((req, res, next) => {
  const p = req.path || '';
  if (p === '/api/admin/sync-from-zonafilme' || p === '/api/admin/sync-zonafilme') {
    return jsonParserSync(req, res, next);
  }
  if (p === '/api/subtitles/upload') {
    return jsonParserSubtitle(req, res, next);
  }
  return jsonParserDefault(req, res, next);
});

// === SILTV_IP_BLOCK_SYSTEM ===
const BLOCKED_IPS_FILE = path.resolve(__dirname, 'data', 'blocked-ips.json');
const IPV4_REGEX = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const IPV6_REGEX = /^[0-9a-fA-F:]{2,39}$/;

function isValidIpAddress(ip) {
  const clean = String(ip || '').trim();
  return IPV4_REGEX.test(clean) || (clean.includes(':') && IPV6_REGEX.test(clean));
}

function getRealClientIp(req) {
  const cfIp = req.headers['cf-connecting-ip'];
  let ip = String(Array.isArray(cfIp) ? cfIp[0] : (cfIp || '')).trim();
  if (!ip) {
    const xff = req.headers['x-forwarded-for'];
    if (xff) ip = String(Array.isArray(xff) ? xff[0] : xff).split(',')[0].trim();
  }
  if (!ip) ip = String(req.ip || req.socket?.remoteAddress || '').trim();
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  return ip;
}

function loadBlockedIps() {
  try {
    if (!fs.existsSync(BLOCKED_IPS_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(BLOCKED_IPS_FILE, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

let blockedIpsCache = loadBlockedIps();
let blockedIpsSet = new Set(blockedIpsCache.map((x) => x.ip));

function saveBlockedIps(items) {
  const dir = path.dirname(BLOCKED_IPS_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(BLOCKED_IPS_FILE, JSON.stringify(items, null, 2), 'utf8');
  blockedIpsCache = items;
  blockedIpsSet = new Set(items.map((x) => x.ip));
  _ipBlockExecFile('sudo', ['/usr/local/bin/siltv-sync-nginx-blocks'], { timeout: 5000 }, () => {});
}

app.use((req, res, next) => {
  const ip = getRealClientIp(req);
  if (ip && ip !== '127.0.0.1' && ip !== '::1' && blockedIpsSet.has(ip)) {
    if (req.path.startsWith('/api/')) {
      return res.status(403).json({ error: 'Acces blocat.', blocked: true });
    }
    return res
      .status(403)
      .type('html')
      .send('<!doctype html><html lang="ro"><head><meta charset="utf-8"><title>403 Acces blocat</title></head><body style="background:#090c12;color:#eef2f9;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div style="text-align:center"><h1>403</h1><p>Accesul de pe aceasta adresa IP este restrictionat.</p></div></body></html>');
  }
  next();
});
// === END SILTV_IP_BLOCK_SYSTEM ===


app.get('/api/health', (_req, res) => {
  res.json({ ok: true, app: 'SilTV', timestamp: Date.now() });
});

// --- Facebook Public Profile Avatar Proxy (/api/facebook-avatar?id=...) ---
const fbAvatarCache = new Map(); // id -> { buffer: Buffer, contentType: string, expiresAt: number }
const FB_AVATAR_TTL_MS = 30 * 60 * 1000; // 30 minutes
const FB_AVATAR_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
const FB_AVATAR_MAX_CACHE_ENTRIES = 100;

function decodeHtmlEntities(input) {
  return String(input || '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x2f;/gi, '/')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function extractOgImageUrl(html) {
  if (!html || typeof html !== 'string') return null;
  const metaRegex = /<meta\b[^>]*>/gi;
  let match;
  while ((match = metaRegex.exec(html)) !== null) {
    const tag = match[0];
    if (!/\b(?:property|name)\s*=\s*["']og:image["']/i.test(tag)) continue;
    const contentMatch = tag.match(/\bcontent\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    const raw = contentMatch ? contentMatch[1] || contentMatch[2] : '';
    if (raw) return decodeHtmlEntities(raw.trim());
  }
  return null;
}

async function validateFbcdnImageUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port && parsed.port !== '443') return null;
  const host = parsed.hostname.toLowerCase();
  if (!host || net.isIP(host)) return null;
  if (host !== 'fbcdn.net' && !host.endsWith('.fbcdn.net')) return null;

  const resolved = await dns.lookup(host, { all: true }).catch(() => []);
  if (!resolved || resolved.length === 0) return null;
  for (const entry of resolved) {
    if (isPrivateIp(entry.address)) return null;
  }
  return parsed.toString();
}

async function fetchFbcdnImage(startUrl) {
  let currentUrl = startUrl;
  for (let hop = 0; hop <= 3; hop++) {
    const safeUrl = await validateFbcdnImageUrl(currentUrl);
    if (!safeUrl) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(safeUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'facebookexternalhit/1.1',
          Accept: 'image/*,*/*;q=0.8',
        },
      });
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const loc = res.headers.get('location');
        if (!loc) return null;
        currentUrl = new URL(loc, safeUrl).toString();
        continue;
      }
      if (!res.ok) return null;
      const contentType = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!contentType.startsWith('image/')) return null;

      const contentLength = Number(res.headers.get('content-length') || 0);
      if (contentLength > FB_AVATAR_MAX_BYTES) return null;

      const arrayBuf = await res.arrayBuffer();
      if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > FB_AVATAR_MAX_BYTES) return null;
      return { buffer: Buffer.from(arrayBuf), contentType };
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

app.get('/api/facebook-avatar', async (req, res) => {
  const clientIp = extractClientIp(req);
  if (!checkRateLimit(analyticsRateMap, `fb_avatar:${clientIp}`, 60, 60_000)) {
    return res.status(429).json({ error: 'Prea multe cereri.' });
  }

  const rawId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
  if (!/^\d{5,25}$/.test(rawId)) {
    return res.status(400).json({ error: 'ID profil Facebook invalid.' });
  }

  const now = Date.now();
  const cached = fbAvatarCache.get(rawId);
  if (cached && now < cached.expiresAt) {
    res.setHeader('Content-Type', cached.contentType);
    res.setHeader('Cache-Control', 'public, max-age=1800');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Avatar-Cache', 'HIT');
    return res.send(cached.buffer);
  }

  try {
    const profileUrl = `https://www.facebook.com/profile.php?id=${rawId}&locale=ro_RO`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let html = '';
    try {
      const profileRes = await fetch(profileUrl, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent': 'facebookexternalhit/1.1',
          'Accept-Language': 'ro-RO,ro;q=0.9',
        },
      });
      if (!profileRes.ok) {
        return res.status(404).json({ error: 'Avatar indisponibil.' });
      }
      html = await profileRes.text();
    } finally {
      clearTimeout(timer);
    }

    const ogImageUrl = extractOgImageUrl(html);
    if (!ogImageUrl) {
      return res.status(404).json({ error: 'Avatar indisponibil.' });
    }

    const imgResult = await fetchFbcdnImage(ogImageUrl);
    if (!imgResult) {
      return res.status(404).json({ error: 'Avatar indisponibil.' });
    }

    if (fbAvatarCache.size >= FB_AVATAR_MAX_CACHE_ENTRIES) {
      const oldestKey = fbAvatarCache.keys().next().value;
      if (oldestKey) fbAvatarCache.delete(oldestKey);
    }
    fbAvatarCache.set(rawId, {
      buffer: imgResult.buffer,
      contentType: imgResult.contentType,
      expiresAt: now + FB_AVATAR_TTL_MS,
    });

    res.setHeader('Content-Type', imgResult.contentType);
    res.setHeader('Cache-Control', 'public, max-age=1800');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Avatar-Cache', 'MISS');
    return res.send(imgResult.buffer);
  } catch {
    return res.status(404).json({ error: 'Avatar indisponibil.' });
  }
});

// Auth policy & Turnstile verification (public pre-auth endpoints)
app.post('/api/auth/check-policy', async (req, res) => {
  try {
    const clientIp = extractClientIp(req);
    const { authPublic } = await getServerConfigs(null);
    const blockedIps = Array.isArray(authPublic.blockedIps) ? authPublic.blockedIps : [];
    if (blockedIps.includes(clientIp)) {
      return res.status(403).json({ allowed: false, error: 'Adresa IP este blocată.' });
    }
    const maxAttempts = Number(authPublic.maxLoginAttemptsPerHour || 5);
    if (!checkRateLimit(authRateMap, clientIp, maxAttempts * 4, 3600_000)) {
      return res.status(429).json({ allowed: false, error: 'Prea multe încercări de la această adresă IP. Încearcă peste o oră.' });
    }
    const email = String(req.body?.email || '').trim().toLowerCase();
    const isRegister = Boolean(req.body?.isRegister);
    if (isRegister && authPublic.registrationEnabled === false) {
      return res.status(403).json({ allowed: false, error: 'Înregistrările noi sunt momentan oprite de administrator.' });
    }
    if (email.includes('@')) {
      const domain = email.split('@')[1];
      const disposable = Array.isArray(authPublic.disposableDomains) ? authPublic.disposableDomains : [];
      const blocked = Array.isArray(authPublic.blockedEmailDomains) ? authPublic.blockedEmailDomains : [];
      const allowed = Array.isArray(authPublic.allowedEmailDomains)
        ? authPublic.allowedEmailDomains.filter(Boolean)
        : [];
      if (isRegister && disposable.includes(domain)) {
        return res.status(400).json({ allowed: false, error: 'Domeniile de email temporare nu sunt permise.' });
      }
      if (blocked.includes(domain)) {
        return res.status(403).json({ allowed: false, error: 'Acest domeniu de email este blocat.' });
      }
      if (allowed.length > 0 && !allowed.includes(domain)) {
        return res.status(403).json({ allowed: false, error: 'Doar anumite domenii de email sunt permise.' });
      }
    }
    return res.json({ allowed: true });
  } catch {
    return res.json({ allowed: true });
  }
});

app.post('/api/auth/verify-turnstile', async (req, res) => {
  try {
    const clientIp = extractClientIp(req);
    const { authPublic } = await getServerConfigs(null);
    const maxAttempts = Number(authPublic.maxLoginAttemptsPerHour || 5);
    if (!checkRateLimit(authRateMap, `ts_${clientIp}`, maxAttempts, 3600_000)) {
      return res.status(429).json({ success: false, error: 'Ai depășit limita de 5 încercări pe oră.' });
    }

    const secret = runtimeSecrets.turnstileSecretKey;
    if (!secret) {
      // Turnstile secret not configured on server; allow only if not strictly enforced
      return res.json({ success: true, skipped: true });
    }
    const token = String(req.body?.token || '');
    if (!token) {
      return res.status(400).json({ success: false, error: 'Te rugăm să completezi verificarea anti-roboți.' });
    }
    const form = new URLSearchParams();
    form.set('secret', secret);
    form.set('response', token);
    form.set('remoteip', clientIp);

    const verifyRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: form,
    });
    const verifyData = await verifyRes.json();
    if (!verifyData.success) {
      return res.status(400).json({ success: false, error: 'Verificarea CAPTCHA a eșuat. Reîncearcă.' });
    }
    return res.json({ success: true });
  } catch {
    return res.status(500).json({ success: false, error: 'Eroare la verificarea CAPTCHA.' });
  }
});

// --- Main Proxy Endpoint (/api/proxy?url=...) ---
app.options('/api/proxy', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Range, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.status(204).end();
});

const handleProxyRequest = async (req, res) => {
  metrics.proxyRequestsTotal++;
  const targetUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  if (!targetUrl) {
    return res.status(400).json({ error: 'Parametrul url lipsește.' });
  }

  const clientAbort = new AbortController();
  let activeNodeStream = null;
  let activeUpstreamBody = null;
  const cleanupClientDisconnect = () => {
    if (!res.writableEnded) {
      clientAbort.abort();
      if (activeNodeStream && !activeNodeStream.destroyed) {
        activeNodeStream.destroy();
      }
      if (activeUpstreamBody && typeof activeUpstreamBody.cancel === 'function') {
        activeUpstreamBody.cancel().catch(() => {});
      }
    }
  };
  res.on('close', cleanupClientDisconnect);

  try {
    const { limits, features } = await getServerConfigs(req.idToken);
    if (clientAbort.signal.aborted) return;
    if (features.maintenanceMode && !req.isAdminUser) {
      return res.status(503).json({ error: features.maintenanceMessage || 'Server în mentenanță.' });
    }
    if (features.proxy === false && !req.isAdminUser) {
      metrics.proxyBlockedTotal++;
      return res.status(403).json({ error: 'Proxy-ul este dezactivat de administrator.' });
    }

    const rpm = Math.max(Number(limits.proxyRequestsPerMinute || 600), 300);
    const rateKey = req.rateKey || req.user?.uid || `ip:${extractClientIp(req)}`;
    if (!checkRateLimit(proxyRateMap, rateKey, rpm, 60_000)) {
      metrics.proxyBlockedTotal++;
      return res.status(429).json({ error: 'Ai depășit limita de cereri proxy pe minut.' });
    }

    const reqHeaders = {
      'User-Agent': limits.proxyUserAgent || 'SilTV-Player/1.0',
      Accept: req.headers.accept || '*/*',
    };
    if (req.headers.range) {
      reqHeaders['Range'] = req.headers.range;
    }

    const { res: upstream, finalUrl } = await fetchWithSafeRedirects(
      targetUrl,
      { method: req.method === 'HEAD' ? 'HEAD' : 'GET', headers: reqHeaders, signal: clientAbort.signal },
      limits
    );

    if (clientAbort.signal.aborted) {
      upstream.body?.cancel().catch(() => {});
      return;
    }

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Content-Type, Accept-Ranges');

    if (!upstream.ok && upstream.status !== 206) {
      upstream.body?.cancel().catch(() => {});
      metrics.proxyErrorsTotal++;
      return res.status(upstream.status).json({ error: `Sursa a răspuns cu codul HTTP ${upstream.status}.` });
    }

    const contentType = (upstream.headers.get('content-type') || 'application/octet-stream').toLowerCase();
    if (req.method === 'HEAD') {
      upstream.body?.cancel().catch(() => {});
      res.status(upstream.status);
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/octet-stream');
      for (const h of ['content-range', 'accept-ranges', 'content-length']) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }
      return res.end();
    }

    const isHlsManifest =
      contentType.includes('mpegurl') ||
      /\.m3u8(\?|$)/i.test(finalUrl);

    if (isHlsManifest) {
      const maxManifestBytes = 5 * 1024 * 1024;
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (clientAbort.signal.aborted) return;
      if (buf.length > maxManifestBytes) {
        return res.status(413).json({ error: 'Manifestul HLS depășește dimensiunea permisă.' });
      }
      const rewritten = rewriteM3u8Manifest(buf.toString('utf8'), finalUrl, req.idToken);
      res.status(200);
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      return res.send(rewritten);
    }

    const isVideoOrBinary =
      contentType.startsWith('video/') ||
      contentType.startsWith('audio/') ||
      contentType.includes('mp2t') ||
      contentType.includes('octet-stream') ||
      /\.(ts|mp4|m4s|aac|mp3|webm|mkv)(\?|$)/i.test(finalUrl);

    res.status(upstream.status);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/octet-stream');
    for (const h of ['content-range', 'accept-ranges', 'content-length']) {
      const val = upstream.headers.get(h);
      if (val) res.setHeader(h, val);
    }

    if (!upstream.body) {
      return res.end();
    }

    activeUpstreamBody = upstream.body;

    if (isVideoOrBinary) {
      // Disable reverse-proxy (Nginx) buffering so live streams start immediately
      res.setHeader('X-Accel-Buffering', 'no');
      res.setHeader('Cache-Control', 'no-store');
      res.flushHeaders();
      // Stream directly without buffering in memory
      const nodeStream = Readable.fromWeb(upstream.body);
      activeNodeStream = nodeStream;
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else if (!res.writableEnded) res.end();
      });
      return nodeStream.pipe(res);
    }

    // Non-video text/XML/M3U/JSON: enforce proxyMaxBytes while streaming
    const maxNonVideoBytes = Number(limits.proxyMaxBytes || 25 * 1024 * 1024);
    let receivedBytes = 0;
    const nodeStream = Readable.fromWeb(upstream.body);
    activeNodeStream = nodeStream;
    nodeStream.on('data', (chunk) => {
      receivedBytes += chunk.length;
      if (receivedBytes > maxNonVideoBytes) {
        nodeStream.destroy(new Error('Răspunsul non-video depășește limita de dimensiune configurată.'));
      }
    });
    nodeStream.on('error', (err) => {
      if (!res.headersSent) {
        res.status(413).json({ error: err.message });
      } else {
        res.destroy();
      }
    });
    return nodeStream.pipe(res);
  } catch (err) {
    if (clientAbort.signal.aborted || err?.name === 'AbortError') {
      if (!res.writableEnded) res.end();
      return;
    }
    metrics.proxyErrorsTotal++;
    const safeUrl = redactUrl(targetUrl);
    console.error('Proxy error:', err.message, 'url=', safeUrl);
    if (res.headersSent) {
      if (!res.writableEnded) res.destroy();
      return;
    }
    const status = err.message.includes('SSRF') || err.message.includes('blocat') ? 403 : 502;
    return res.status(status).json({ error: err.message || 'Eroare la accesarea sursei prin proxy.' });
  }
};

app.get('/api/proxy', requirePlayerAccess, handleProxyRequest);
app.head('/api/proxy', requirePlayerAccess, handleProxyRequest);

// === SILTV YT-STREAM START ===
const YT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const YT_CONSENT_COOKIE =
  'SOCS=CAESEwgDEgk0ODE3Nzk3MjQaAmVuIAEaBgiA_LyaBg; CONSENT=YES+cb.20260101-01-p0.ro+FX+111';
const _ytHttpsAgent = new _ytHttps.Agent({ keepAlive: true, family: 4, maxSockets: 32 });
const _ytHttpAgent = new _ytHttp.Agent({ keepAlive: true, family: 4, maxSockets: 32 });

const ytStreamCache = new Map(); // videoId -> { mode, masterM3u8, directUrl, label, expiresAt, pending }
const ytAssetMap = new Map(); // key -> { url, mime, headers, vodM3u8, pendingVod, vttText, durationSec, addedAt }

function ytHttpRequest(targetUrl, opts = {}) {
  const {
    method = 'GET',
    headers = {},
    timeoutMs = 20000,
    signal = null,
    redirectsLeft = 5,
  } = opts;

  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      return reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    }
    let parsed;
    try {
      parsed = new URL(targetUrl);
    } catch (e) {
      return reject(e);
    }

    const isHttps = parsed.protocol === 'https:';
    const mod = isHttps ? _ytHttps : _ytHttp;
    const reqHeaders = {
      'User-Agent': YT_UA,
      'Accept-Encoding': 'identity',
      ...headers,
    };

    const req = mod.request(
      parsed,
      {
        method,
        headers: reqHeaders,
        family: 4,
        agent: isHttps ? _ytHttpsAgent : _ytHttpAgent,
        timeout: timeoutMs,
      },
      (res) => {
        if (signal && onAbort) signal.removeEventListener('abort', onAbort);
        const code = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(code) && res.headers.location && redirectsLeft > 0) {
          res.resume();
          const nextUrl = new URL(res.headers.location, targetUrl).toString();
          return ytHttpRequest(nextUrl, {
            method: code === 303 ? 'GET' : method,
            headers,
            timeoutMs,
            signal,
            redirectsLeft: redirectsLeft - 1,
          }).then(resolve, reject);
        }
        resolve({ res, req });
      }
    );

    const onAbort = () => {
      req.destroy(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    req.on('timeout', () => {
      req.destroy(new Error(`Timeout upstream (${timeoutMs}ms)`));
    });
    req.on('error', (err) => {
      if (signal && onAbort) signal.removeEventListener('abort', onAbort);
      reject(err);
    });
    req.end();
  });
}

function readStreamToBuffer(stream) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    stream.on('data', (c) => chunks.push(c));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
  });
}

function sanitizeUpstreamHeaders(raw) {
  const out = { 'User-Agent': YT_UA };
  if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw)) {
      if (typeof v !== 'string') continue;
      const lk = k.toLowerCase();
      if (lk === 'user-agent' || lk === 'accept' || lk === 'accept-language' || lk === 'referer' || lk === 'cookie') {
        out[k] = v;
      }
    }
  }
  out['Accept-Encoding'] = 'identity';
  return out;
}

function registerYtAsset(url, mime = 'video/mp4', rawHeaders = null, extra = {}) {
  const key = _ytCreateHash('sha1').update(`${mime}|${url}`).digest('hex').slice(0, 20);
  const headers = sanitizeUpstreamHeaders(rawHeaders);
  const existing = ytAssetMap.get(key);
  if (existing) {
    existing.url = url;
    existing.mime = mime;
    existing.headers = headers;
    existing.addedAt = Date.now();
    Object.assign(existing, extra);
  } else {
    ytAssetMap.set(key, {
      url,
      mime,
      headers,
      vodM3u8: null,
      pendingVod: null,
      vttText: null,
      durationSec: 7200,
      addedAt: Date.now(),
      ...extra,
    });
  }
  if (ytAssetMap.size > 30000) {
    let removed = 0;
    for (const k of ytAssetMap.keys()) {
      ytAssetMap.delete(k);
      if (++removed >= 5000) break;
    }
  }
  return key;
}

function extractUrlExpireMs(url) {
  let expiresAt = Date.now() + 2 * 60 * 60_000;
  try {
    const parsed = new URL(url);
    const expSec = Number(parsed.searchParams.get('expire'));
    if (Number.isFinite(expSec) && expSec > 0) {
      expiresAt = Math.max(Date.now() + 5 * 60_000, expSec * 1000 - 10 * 60_000);
    }
  } catch {
    // Fallback to default expiration window
  }
  return expiresAt;
}

function ensureFmtVtt(rawUrl, tlang = '') {
  try {
    const u = new URL(rawUrl);
    u.searchParams.set('fmt', 'vtt');
    if (tlang) u.searchParams.set('tlang', tlang);
    return u.toString();
  } catch {
    return rawUrl;
  }
}

async function fetchCaptionTracksFromWatchPage(videoId) {
  try {
    const { res } = await ytHttpRequest(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=ro`, {
      method: 'GET',
      headers: {
        'User-Agent': YT_UA,
        'Accept-Language': 'ro-RO,ro;q=0.9,en-US;q=0.8,en;q=0.7',
        Cookie: YT_CONSENT_COOKIE,
      },
      timeoutMs: 12000,
    });
    const code = res.statusCode || 0;
    if (code !== 200) {
      res.resume();
      return [];
    }
    const html = (await readStreamToBuffer(res)).toString('utf8');
    const key = '"captionTracks":[';
    const idx = html.indexOf(key);
    if (idx === -1) return [];
    const start = idx + key.length - 1;
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let j = start; j < html.length; j++) {
      const c = html[j];
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
      } else {
        if (c === '"') inStr = true;
        else if (c === '[') depth++;
        else if (c === ']' && --depth === 0) {
          const parsed = JSON.parse(html.slice(start, j + 1));
          return Array.isArray(parsed) ? parsed : [];
        }
      }
    }
  } catch {
    // Caption track fallback unavailable
  }
  return [];
}

function pickVttFromYtDlpList(list) {
  if (!Array.isArray(list) || !list.length) return null;
  const vtt = list.find((f) => f && f.url && f.ext === 'vtt');
  if (vtt) return vtt.url;
  const any = list.find((f) => f && f.url);
  return any ? ensureFmtVtt(any.url) : null;
}

async function collectYoutubeSubtitles(videoId, info) {
  const durationSec = Math.max(60, Math.ceil(Number(info?.duration) || 7200));
  const collected = [];
  const addedLangs = new Set();

  const pushTrack = (lang, label, url, isDefault = false) => {
    const normLang = String(lang || 'ro').toLowerCase().split('-')[0] || 'ro';
    if (!url || addedLangs.has(normLang)) return;
    addedLangs.add(normLang);
    const key = registerYtAsset(
      url,
      'text/vtt; charset=utf-8',
      { Cookie: YT_CONSENT_COOKIE, 'Accept-Language': 'ro-RO,ro;q=0.9,en;q=0.8' },
      { durationSec }
    );
    collected.push({ key, lang: normLang, label, isDefault });
  };

  const manual = info?.subtitles && typeof info.subtitles === 'object' ? info.subtitles : {};
  const auto = info?.automatic_captions && typeof info.automatic_captions === 'object' ? info.automatic_captions : {};

  const findKey = (obj, re) => Object.keys(obj).find((k) => re.test(k));

  // 1. Din yt-dlp JSON
  const roManualKey = findKey(manual, /^ro(\b|-)/i);
  const roAutoKey = findKey(auto, /^ro(\b|-)/i);
  const enManualKey = findKey(manual, /^en(\b|-)/i);
  const enAutoKey = findKey(auto, /^en(\b|-)/i);

  if (roManualKey) {
    const u = pickVttFromYtDlpList(manual[roManualKey]);
    if (u) pushTrack('ro', 'Română', u, true);
  } else if (roAutoKey) {
    const u = pickVttFromYtDlpList(auto[roAutoKey]);
    if (u) pushTrack('ro', 'Română (auto)', u, true);
  }

  let enUrl = null;
  if (enManualKey) enUrl = pickVttFromYtDlpList(manual[enManualKey]);
  else if (enAutoKey) enUrl = pickVttFromYtDlpList(auto[enAutoKey]);

  // 2. Fallback direct din pagina YouTube cu cookie EU consent (prinde si captionTracks + traducere automata RO)
  if (!addedLangs.has('ro')) {
    const pageTracks = await fetchCaptionTracksFromWatchPage(videoId);
    if (pageTracks.length > 0) {
      const roPageManual = pageTracks.find((t) => /^ro(\b|-)/i.test(t.languageCode || '') && t.kind !== 'asr');
      const roPageAuto = pageTracks.find((t) => /^ro(\b|-)/i.test(t.languageCode || ''));
      if (roPageManual?.baseUrl) {
        pushTrack('ro', 'Română', ensureFmtVtt(roPageManual.baseUrl), true);
      } else if (roPageAuto?.baseUrl) {
        pushTrack('ro', 'Română (auto)', ensureFmtVtt(roPageAuto.baseUrl), true);
      } else {
        const translatable =
          pageTracks.find((t) => /^en(\b|-)/i.test(t.languageCode || '') && t.kind !== 'asr' && t.isTranslatable) ||
          pageTracks.find((t) => /^en(\b|-)/i.test(t.languageCode || '') && t.isTranslatable) ||
          pageTracks.find((t) => t.isTranslatable && t.baseUrl);
        if (translatable?.baseUrl) {
          pushTrack('ro', 'Română (tradus)', ensureFmtVtt(translatable.baseUrl, 'ro'), true);
        }
      }
      if (!enUrl) {
        const enPage =
          pageTracks.find((t) => /^en(\b|-)/i.test(t.languageCode || '') && t.kind !== 'asr') ||
          pageTracks.find((t) => /^en(\b|-)/i.test(t.languageCode || ''));
        if (enPage?.baseUrl) enUrl = ensureFmtVtt(enPage.baseUrl);
      }
    }
  }

  // Daca avem doar engleza din timedtext si inca nu avem romana, cere traducere automata RO
  if (!addedLangs.has('ro') && enUrl && /timedtext/i.test(enUrl)) {
    pushTrack('ro', 'Română (tradus)', ensureFmtVtt(enUrl, 'ro'), true);
  }

  if (enUrl) {
    pushTrack('en', 'English', enUrl, collected.length === 0);
  }

  return collected;
}

function rewriteYtHlsPlaylist(text, baseUrl, rawHeaders = null) {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/g, (m, uri) => {
          try {
            const abs = new URL(uri, baseUrl).toString();
            const ext = /\.m3u8(\?|$)|hls_playlist/i.test(abs) ? '.m3u8' : '.mp4';
            return `URI="/api/yt-seg/${registerYtAsset(abs, 'video/mp4', rawHeaders)}${ext}"`;
          } catch {
            return m;
          }
        });
      }
      try {
        const abs = new URL(trimmed, baseUrl).toString();
        const ext = /\.m3u8(\?|$)|hls_playlist/i.test(abs) ? '.m3u8' : '.ts';
        return `/api/yt-seg/${registerYtAsset(abs, 'video/mp2t', rawHeaders)}${ext}`;
      } catch {
        return line;
      }
    })
    .join('\n');
}

async function fetchByteRangeBuffer(entry, start, end) {
  const { res } = await ytHttpRequest(entry.url, {
    method: 'GET',
    headers: { ...(entry.headers || {}), Range: `bytes=${start}-${end}` },
    timeoutMs: 20000,
  });
  const code = res.statusCode || 0;
  if (code !== 200 && code !== 206) {
    res.resume();
    throw new Error(`Range upstream HTTP ${code}`);
  }
  return readStreamToBuffer(res);
}

async function buildVodM3u8FromDashMp4(key, entry) {
  let baseOffset = 0;
  let buf = await fetchByteRangeBuffer(entry, 0, 65535);
  let sidxAbsStart = -1;
  let sidxSize = 0;
  let sidxHeader = 8;
  let sidxBuf = null;

  for (let hop = 0; hop < 4 && sidxAbsStart === -1; hop++) {
    let pos = 0;
    while (pos + 8 <= buf.length) {
      let size = buf.readUInt32BE(pos);
      const type = buf.toString('ascii', pos + 4, pos + 8);
      let headerSize = 8;
      if (size === 1) {
        if (pos + 16 > buf.length) break;
        size = Number(buf.readBigUInt64BE(pos + 8));
        headerSize = 16;
      } else if (size < 8) {
        break;
      }

      if (type === 'sidx') {
        sidxAbsStart = baseOffset + pos;
        sidxSize = size;
        sidxHeader = headerSize;
        if (pos + size <= buf.length) {
          sidxBuf = buf.subarray(pos, pos + size);
        }
        break;
      }

      if (pos + size > buf.length) {
        baseOffset = baseOffset + pos + size;
        buf = await fetchByteRangeBuffer(entry, baseOffset, baseOffset + 65535);
        pos = -1;
        break;
      }
      pos += size;
    }
    if (pos !== -1) break;
  }

  if (sidxAbsStart === -1 || sidxSize < 32) {
    throw new Error('Box-ul sidx nu a fost gasit in stream-ul DASH MP4.');
  }
  if (!sidxBuf) {
    sidxBuf = await fetchByteRangeBuffer(entry, sidxAbsStart, sidxAbsStart + sidxSize - 1);
  }

  let p = sidxHeader;
  const version = sidxBuf.readUInt8(p);
  p += 4;
  p += 4;
  const timescale = sidxBuf.readUInt32BE(p);
  p += 4;
  if (!timescale) throw new Error('Timescale invalid in sidx.');

  let firstOffset = 0;
  if (version === 0) {
    p += 4;
    firstOffset = sidxBuf.readUInt32BE(p);
    p += 4;
  } else {
    p += 8;
    firstOffset = Number(sidxBuf.readBigUInt64BE(p));
    p += 8;
  }

  p += 2;
  const refCount = sidxBuf.readUInt16BE(p);
  p += 2;
  if (!refCount || p + refCount * 12 > sidxBuf.length) {
    throw new Error('Structura sidx incompleta.');
  }

  let cur = sidxAbsStart + sidxSize + firstOffset;
  let maxDur = 1;
  const segments = [];
  for (let i = 0; i < refCount; i++) {
    const word0 = sidxBuf.readUInt32BE(p);
    p += 4;
    const refSize = word0 & 0x7fffffff;
    const subsegDur = sidxBuf.readUInt32BE(p);
    p += 4;
    p += 4;
    const dur = subsegDur / timescale;
    if (dur > maxDur) maxDur = dur;
    segments.push({ start: cur, end: cur + refSize - 1, dur });
    cur += refSize;
  }

  const lines = [
    '#EXTM3U',
    '#EXT-X-VERSION:7',
    `#EXT-X-TARGETDURATION:${Math.max(1, Math.ceil(maxDur))}`,
    '#EXT-X-MEDIA-SEQUENCE:0',
    '#EXT-X-PLAYLIST-TYPE:VOD',
    `#EXT-X-MAP:URI="/api/yt-range/${key}.mp4?r=0-${sidxAbsStart - 1}"`,
  ];
  for (const seg of segments) {
    lines.push(`#EXTINF:${seg.dur.toFixed(6)},`);
    lines.push(`/api/yt-range/${key}.m4s?r=${seg.start}-${seg.end}`);
  }
  lines.push('#EXT-X-ENDLIST');
  return lines.join('\n') + '\n';
}

function qualityTierRank(w, h) {
  const is720 = (w >= 1200 && w <= 1360) || h === 720;
  const is1080 = (w >= 1800 && w <= 2000) || h === 1080;
  if (is720) return 0;
  if (is1080) return 1;
  if (w >= 850 || h >= 480) return 2;
  return 3;
}

function dedupeAndSortVariants(list) {
  const byRes = new Map();
  for (const f of list) {
    const w = f.width || 0;
    const h = f.height || 0;
    if (w < 600 && h < 360) continue;
    const resKey = `${w}x${h}`;
    if (!byRes.has(resKey)) byRes.set(resKey, f);
  }
  return [...byRes.values()].sort(
    (a, b) =>
      qualityTierRank(a.width || 0, a.height || 0) - qualityTierRank(b.width || 0, b.height || 0) ||
      (b.width || 0) - (a.width || 0) ||
      (b.height || 0) - (a.height || 0)
  );
}

function appendSubtitleHeaders(lines, subTracks) {
  for (const st of subTracks) {
    const safeName = String(st.label || st.lang).replace(/"/g, "'");
    lines.push(
      `#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="ytsubs",NAME="${safeName}",LANGUAGE="${st.lang}",DEFAULT=${st.isDefault ? 'YES' : 'NO'},AUTOSELECT=YES,URI="/api/yt-sub/${st.key}.m3u8"`
    );
  }
}

function pickYoutubeStreams(info, subTracks = []) {
  const formats = Array.isArray(info?.formats) ? info.formats.filter((f) => f && f.url) : [];
  const isHls = (f) => f.protocol === 'm3u8_native' || f.protocol === 'm3u8' || /\.m3u8(\?|$)/i.test(f.url);
  const isAvc = (f) => /^(avc1|h264)/i.test(f.vcodec || '');
  const isAac = (f) => /^(mp4a|aac)/i.test(f.acodec || '');
  const hasV = (f) => Boolean(f.vcodec && f.vcodec !== 'none');
  const hasA = (f) => Boolean(f.acodec && f.acodec !== 'none');
  const isHdLike = (f) => (f?.width || 0) >= 850 || (f?.height || 0) >= 480;
  const subAttr = subTracks.length > 0 ? ',SUBTITLES="ytsubs"' : '';

  // 1. Native HLS HD
  const hlsFormats = formats.filter(isHls);
  const hlsVideoOnly = hlsFormats
    .filter((f) => hasV(f) && !hasA(f) && isAvc(f) && (f.width || 0) <= 1920 && (f.height || 0) <= 1080)
    .sort((a, b) => (b.width || 0) - (a.width || 0) || (b.height || 0) - (a.height || 0) || (b.tbr || 0) - (a.tbr || 0));
  const hlsAudioOnly = hlsFormats
    .filter((f) => !hasV(f) && hasA(f))
    .sort((a, b) => (isAac(b) ? 1 : 0) - (isAac(a) ? 1 : 0) || (b.abr || b.tbr || 0) - (a.abr || a.tbr || 0));
  const hlsCombined = hlsFormats
    .filter((f) => hasV(f) && hasA(f) && (f.width || 0) <= 1920 && (f.height || 0) <= 1080)
    .sort((a, b) => (b.width || 0) - (a.width || 0) || (b.height || 0) - (a.height || 0) || (b.tbr || 0) - (a.tbr || 0));

  if (isHdLike(hlsVideoOnly[0]) && hlsAudioOnly.length > 0) {
    const variants = dedupeAndSortVariants(hlsVideoOnly);
    const audio = hlsAudioOnly[0];
    const audioKey = registerYtAsset(audio.url, 'audio/mp4', audio.http_headers);
    const lines = [
      '#EXTM3U',
      '#EXT-X-VERSION:4',
      `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="ytaud",NAME="Audio",DEFAULT=YES,AUTOSELECT=YES,URI="/api/yt-seg/${audioKey}.m3u8"`,
    ];
    appendSubtitleHeaders(lines, subTracks);
    for (const v of variants) {
      const vKey = registerYtAsset(v.url, 'video/mp4', v.http_headers);
      const bw = Math.round(((v.tbr || 1800) + (audio.abr || audio.tbr || 128)) * 1000);
      const resAttr = v.width && v.height ? `,RESOLUTION=${v.width}x${v.height}` : '';
      const codecsOk =
        /^(avc1)\.[0-9a-f.]+$/i.test(v.vcodec || '') && /^(mp4a)\.[0-9a-f.]+$/i.test(audio.acodec || '');
      const codecsAttr = codecsOk ? `,CODECS="${v.vcodec},${audio.acodec}"` : '';
      lines.push(`#EXT-X-STREAM-INF:BANDWIDTH=${bw}${resAttr}${codecsAttr},AUDIO="ytaud"${subAttr}`);
      lines.push(`/api/yt-seg/${vKey}.m3u8`);
    }
    return {
      mode: 'hls-native',
      masterM3u8: lines.join('\n') + '\n',
      label: `hls-native-${variants[0].width}x${variants[0].height}-subs${subTracks.length}`,
      expiresAt: extractUrlExpireMs(variants[0].url),
    };
  }

  if (isHdLike(hlsCombined[0])) {
    const variants = dedupeAndSortVariants(hlsCombined);
    const lines = ['#EXTM3U', '#EXT-X-VERSION:3'];
    appendSubtitleHeaders(lines, subTracks);
    for (const v of variants) {
      const vKey = registerYtAsset(v.url, 'video/mp4', v.http_headers);
      const bw = Math.round((v.tbr || 2200) * 1000);
      const resAttr = v.width && v.height ? `,RESOLUTION=${v.width}x${v.height}` : '';
      lines.push(`#EXT-X-STREAM-INF:BANDWIDTH=${bw}${resAttr}${subAttr}`);
      lines.push(`/api/yt-seg/${vKey}.m3u8`);
    }
    return {
      mode: 'hls-native',
      masterM3u8: lines.join('\n') + '\n',
      label: `hls-native-${variants[0].width}x${variants[0].height}-subs${subTracks.length}`,
      expiresAt: extractUrlExpireMs(variants[0].url),
    };
  }

  // 2. DASH fMP4 (H.264 + AAC) -> HLS v7 VOD direct din sidx
  const dashVideos = formats
    .filter(
      (f) =>
        !isHls(f) &&
        hasV(f) &&
        !hasA(f) &&
        isAvc(f) &&
        (f.width || 0) <= 1920 &&
        (f.height || 0) <= 1080 &&
        (f.ext === 'mp4' || /mp4/i.test(f.container || ''))
    )
    .sort((a, b) => (b.width || 0) - (a.width || 0) || (b.height || 0) - (a.height || 0) || (b.tbr || 0) - (a.tbr || 0));

  const dashAudios = formats
    .filter(
      (f) =>
        !isHls(f) &&
        !hasV(f) &&
        hasA(f) &&
        isAac(f) &&
        (f.ext === 'm4a' || f.ext === 'mp4' || /mp4|m4a/i.test(f.container || ''))
    )
    .sort((a, b) => (b.abr || b.tbr || 0) - (a.abr || a.tbr || 0));

  if (dashVideos.length > 0 && dashAudios.length > 0) {
    const variants = dedupeAndSortVariants(dashVideos);
    const audio = dashAudios[0];
    const audioKey = registerYtAsset(audio.url, 'audio/mp4', audio.http_headers);
    const lines = [
      '#EXTM3U',
      '#EXT-X-VERSION:7',
      '#EXT-X-INDEPENDENT-SEGMENTS',
      `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="ytaud",NAME="Audio",DEFAULT=YES,AUTOSELECT=YES,URI="/api/yt-fmp4/${audioKey}.m3u8"`,
    ];
    appendSubtitleHeaders(lines, subTracks);
    for (const v of variants) {
      const vKey = registerYtAsset(v.url, 'video/mp4', v.http_headers);
      const bw = Math.round(((v.tbr || 1800) + (audio.abr || audio.tbr || 128)) * 1000);
      const resAttr = v.width && v.height ? `,RESOLUTION=${v.width}x${v.height}` : '';
      const codecsOk =
        /^(avc1)\.[0-9a-f.]+$/i.test(v.vcodec || '') && /^(mp4a)\.[0-9a-f.]+$/i.test(audio.acodec || '');
      const codecsAttr = codecsOk ? `,CODECS="${v.vcodec},${audio.acodec}"` : '';
      lines.push(`#EXT-X-STREAM-INF:BANDWIDTH=${bw}${resAttr}${codecsAttr},AUDIO="ytaud"${subAttr}`);
      lines.push(`/api/yt-fmp4/${vKey}.m3u8`);
    }
    return {
      mode: 'hls-fmp4',
      masterM3u8: lines.join('\n') + '\n',
      label: `hls-fmp4-${variants[0].width}x${variants[0].height}-subs${subTracks.length}`,
      expiresAt: extractUrlExpireMs(variants[0].url),
    };
  }

  // 3. Fallback progresiv MP4 combinat
  const combinedMp4 = formats
    .filter((f) => !isHls(f) && hasV(f) && hasA(f))
    .sort((a, b) => (b.width || 0) - (a.width || 0) || (b.height || 0) - (a.height || 0) || (b.tbr || 0) - (a.tbr || 0));
  if (combinedMp4.length > 0) {
    return {
      mode: 'mp4-direct',
      directUrl: combinedMp4[0].url,
      headers: sanitizeUpstreamHeaders(combinedMp4[0].http_headers),
      label: `mp4-direct-${combinedMp4[0].width || 0}x${combinedMp4[0].height || 0}`,
      expiresAt: extractUrlExpireMs(combinedMp4[0].url),
    };
  }

  throw new Error('Nu am gasit formate redabile pentru acest clip YouTube.');
}

function resolveYoutubeStreams(videoId, forceRefresh = false) {
  const now = Date.now();
  const cached = ytStreamCache.get(videoId);
  if (!forceRefresh && cached) {
    if (cached.mode && cached.expiresAt > now) return Promise.resolve(cached);
    if (cached.pending) return cached.pending;
  }

  const pending = new Promise((resolve, reject) => {
    _ipBlockExecFile(
      '/usr/local/bin/yt-dlp',
      [
        '-4',
        '--no-playlist',
        '--no-warnings',
        '--js-runtimes',
        `node:${process.execPath}`,
        '--remote-components',
        'ejs:github',
        '--extractor-args',
        'youtube:player_client=default,web_safari',
        '-J',
        `https://www.youtube.com/watch?v=${videoId}`,
      ],
      {
        timeout: 35000,
        maxBuffer: 15 * 1024 * 1024,
        env: { ...process.env, HOME: process.env.HOME || '/root' },
      },
      async (err, stdout, stderr) => {
        if (err) {
          ytStreamCache.delete(videoId);
          return reject(new Error((stderr || err.message || 'yt-dlp error').trim().slice(0, 300)));
        }
        try {
          const info = JSON.parse(stdout);
          const subTracks = await collectYoutubeSubtitles(videoId, info);
          const picked = pickYoutubeStreams(info, subTracks);
          ytStreamCache.set(videoId, { ...picked, pending: null });
          resolve(picked);
        } catch (parseErr) {
          ytStreamCache.delete(videoId);
          reject(new Error(parseErr.message || 'Eroare parsare metadate YouTube.'));
        }
      }
    );
  });

  ytStreamCache.set(videoId, { mode: null, expiresAt: 0, pending });
  return pending;
}

async function handleYoutubeStreamRequest(req, res) {
  const clientIp = extractClientIp(req);
  if (!checkRateLimit(proxyRateMap, `yt_stream:${clientIp}`, 30, 60_000)) {
    return res.status(429).json({ error: 'Prea multe cereri YouTube stream. Încearcă din nou într-un minut.' });
  }
  if (ytStreamCache.size > 200) {
    const firstKey = ytStreamCache.keys().next().value;
    if (firstKey) ytStreamCache.delete(firstKey);
  }
  const rawParam = String(req.params.videoId || '').trim();
  const isMp4Req = /\.mp4$/i.test(rawParam);
  const videoId = rawParam.replace(/\.(m3u8|mp4)$/i, '');
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
    return res.status(400).json({ error: 'ID YouTube invalid.' });
  }

  const controller = new AbortController();
  let upstreamRef = null;
  res.on('close', () => {
    if (!res.writableEnded) {
      controller.abort();
      if (upstreamRef && !upstreamRef.destroyed) upstreamRef.destroy();
    }
  });

  try {
    const data = await resolveYoutubeStreams(videoId, req.query.refresh === '1');
    if (controller.signal.aborted) return;

    if (!isMp4Req && (data.mode === 'hls-native' || data.mode === 'hls-fmp4')) {
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-YT-Mode', data.label);
      return res.status(200).send(req.method === 'HEAD' ? '' : data.masterM3u8);
    }

    const fallbackUrl = data.directUrl;
    if (!fallbackUrl) {
      return res.status(502).json({ error: 'Stream direct indisponibil pentru acest clip.' });
    }
    const headers = { ...(data.headers || { 'User-Agent': YT_UA }) };
    if (req.headers.range) headers.Range = req.headers.range;
    const { res: upstream } = await ytHttpRequest(fallbackUrl, {
      method: req.method === 'HEAD' ? 'HEAD' : 'GET',
      headers,
      signal: controller.signal,
    });
    upstreamRef = upstream;
    const code = upstream.statusCode || 502;
    if (code !== 200 && code !== 206) {
      upstream.resume();
      return res.status(502).json({ error: `YouTube upstream HTTP ${code}` });
    }
    res.status(code);
    res.setHeader('Content-Type', upstream.headers['content-type'] || 'video/mp4');
    res.setHeader('Accept-Ranges', upstream.headers['accept-ranges'] || 'bytes');
    res.setHeader('X-Accel-Buffering', 'no');
    if (upstream.headers['content-length']) res.setHeader('Content-Length', upstream.headers['content-length']);
    if (upstream.headers['content-range']) res.setHeader('Content-Range', upstream.headers['content-range']);
    if (req.method === 'HEAD') {
      upstream.resume();
      return res.end();
    }
    res.flushHeaders();
    upstream.on('error', () => {
      if (!res.headersSent) res.status(502).end();
      else res.destroy();
    });
    return upstream.pipe(res);
  } catch (err) {
    if (controller.signal.aborted) return;
    console.error('YT-Stream VOD error:', err.code || err.message, 'videoId=', videoId);
    if (!res.headersSent) {
      return res.status(502).json({ error: `${err.code ? err.code + ': ' : ''}${err.message}` });
    }
    res.destroy();
  }
}

function handleYoutubeSubPlaylist(req, res) {
  const key = String(req.params.assetId || '').replace(/\.m3u8$/i, '');
  const entry = ytAssetMap.get(key);
  if (!entry) return res.status(404).end();

  const dur = Math.max(60, Math.ceil(Number(entry.durationSec) || 7200));
  const m3u8 = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    `#EXT-X-TARGETDURATION:${dur}`,
    '#EXT-X-MEDIA-SEQUENCE:0',
    '#EXT-X-PLAYLIST-TYPE:VOD',
    `#EXTINF:${dur}.000,`,
    `/api/yt-sub-vtt/${key}.vtt`,
    '#EXT-X-ENDLIST',
    '',
  ].join('\n');

  res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
  res.setHeader('Cache-Control', 'private, max-age=600');
  return res.status(200).send(req.method === 'HEAD' ? '' : m3u8);
}

async function handleYoutubeSubVtt(req, res) {
  const key = String(req.params.assetId || '').replace(/\.vtt$/i, '');
  const entry = ytAssetMap.get(key);
  if (!entry) return res.status(404).end();

  try {
    if (!entry.vttText) {
      const { res: upstream } = await ytHttpRequest(entry.url, {
        method: 'GET',
        headers: entry.headers || { 'User-Agent': YT_UA, Cookie: YT_CONSENT_COOKIE },
        timeoutMs: 15000,
      });
      const code = upstream.statusCode || 502;
      if (code !== 200) {
        upstream.resume();
        return res.status(502).end();
      }
      let txt = (await readStreamToBuffer(upstream)).toString('utf8').replace(/^\uFEFF/, '');
      if (!txt.trimStart().startsWith('WEBVTT')) {
        txt = 'WEBVTT\n\n' + txt;
      }
      entry.vttText = txt;
    }
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    return res.status(200).send(req.method === 'HEAD' ? '' : entry.vttText);
  } catch (err) {
    console.error('YT-Sub VTT error:', err.code || err.message);
    return res.status(502).end();
  }
}

async function handleYoutubeFmp4Playlist(req, res) {
  const key = String(req.params.assetId || '').replace(/\.m3u8$/i, '');
  const entry = ytAssetMap.get(key);
  if (!entry) return res.status(404).json({ error: 'Playlist YouTube expirat.' });

  try {
    if (!entry.vodM3u8) {
      if (!entry.pendingVod) {
        entry.pendingVod = buildVodM3u8FromDashMp4(key, entry)
          .then((m3u8) => {
            entry.vodM3u8 = m3u8;
            entry.pendingVod = null;
            return m3u8;
          })
          .catch((err) => {
            entry.pendingVod = null;
            throw err;
          });
      }
      await entry.pendingVod;
    }
    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.status(200).send(req.method === 'HEAD' ? '' : entry.vodM3u8);
  } catch (err) {
    console.error('YT-fMP4 playlist error:', err.code || err.message);
    return res.status(502).json({ error: `${err.code ? err.code + ': ' : ''}${err.message}` });
  }
}

async function handleYoutubeRangeRequest(req, res) {
  const key = String(req.params.assetId || '').replace(/\.(mp4|m4s|m4a)$/i, '');
  const entry = ytAssetMap.get(key);
  if (!entry) return res.status(404).end();

  const m = String(req.query.r || '').match(/^(\d+)-(\d+)$/);
  if (!m) return res.status(400).end();
  const start = Number(m[1]);
  const end = Number(m[2]);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || end - start > 30 * 1024 * 1024) {
    return res.status(400).end();
  }

  const controller = new AbortController();
  let upstreamRef = null;
  res.on('close', () => {
    if (!res.writableEnded) {
      controller.abort();
      if (upstreamRef && !upstreamRef.destroyed) upstreamRef.destroy();
    }
  });

  try {
    const { res: upstream } = await ytHttpRequest(entry.url, {
      method: req.method === 'HEAD' ? 'HEAD' : 'GET',
      headers: { ...(entry.headers || {}), Range: `bytes=${start}-${end}` },
      signal: controller.signal,
    });
    upstreamRef = upstream;
    const code = upstream.statusCode || 502;
    if (code !== 200 && code !== 206) {
      upstream.resume();
      return res.status(502).end();
    }
    res.status(200);
    res.setHeader('Content-Type', entry.mime || 'video/mp4');
    res.setHeader('Content-Length', upstream.headers['content-length'] || String(end - start + 1));
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Accel-Buffering', 'no');
    if (req.method === 'HEAD') {
      upstream.resume();
      return res.end();
    }
    res.flushHeaders();
    upstream.on('error', () => {
      if (!res.headersSent) res.status(502).end();
      else res.destroy();
    });
    return upstream.pipe(res);
  } catch (err) {
    if (controller.signal.aborted) return;
    console.error('YT-Range error:', err.code || err.message);
    if (!res.headersSent) res.status(502).end();
    else res.destroy();
  }
}

async function handleYoutubeAssetRequest(req, res) {
  const key = String(req.params.assetId || '').replace(/\.(m3u8|ts|mp4|m4s)$/i, '');
  const entry = ytAssetMap.get(key);
  if (!entry) return res.status(404).json({ error: 'Segment YouTube expirat.' });

  const controller = new AbortController();
  let upstreamRef = null;
  res.on('close', () => {
    if (!res.writableEnded) {
      controller.abort();
      if (upstreamRef && !upstreamRef.destroyed) upstreamRef.destroy();
    }
  });

  try {
    const headers = { ...(entry.headers || {}) };
    if (req.headers.range) headers.Range = req.headers.range;
    const { res: upstream } = await ytHttpRequest(entry.url, {
      method: req.method === 'HEAD' ? 'HEAD' : 'GET',
      headers,
      signal: controller.signal,
    });
    upstreamRef = upstream;
    const code = upstream.statusCode || 502;
    if (code !== 200 && code !== 206) {
      upstream.resume();
      return res.status(502).json({ error: `Upstream YouTube HTTP ${code}` });
    }

    const ct = upstream.headers['content-type'] || '';
    const isPlaylist =
      /mpegurl/i.test(ct) || /\.m3u8(\?|$)|hls_playlist/i.test(entry.url) || /\.m3u8$/i.test(req.params.assetId || '');

    if (isPlaylist && req.method !== 'HEAD') {
      const bodyText = (await readStreamToBuffer(upstream)).toString('utf8');
      if (bodyText.trimStart().startsWith('#EXTM3U')) {
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).send(rewriteYtHlsPlaylist(bodyText, entry.url, entry.headers));
      }
      res.setHeader('Content-Type', ct || 'application/octet-stream');
      return res.status(200).send(bodyText);
    }

    res.status(code);
    res.setHeader('Content-Type', ct || 'video/mp2t');
    res.setHeader('Accept-Ranges', upstream.headers['accept-ranges'] || 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Accel-Buffering', 'no');
    if (upstream.headers['content-length']) res.setHeader('Content-Length', upstream.headers['content-length']);
    if (upstream.headers['content-range']) res.setHeader('Content-Range', upstream.headers['content-range']);
    if (req.method === 'HEAD') {
      upstream.resume();
      return res.end();
    }
    res.flushHeaders();
    upstream.on('error', () => {
      if (!res.headersSent) res.status(502).end();
      else res.destroy();
    });
    return upstream.pipe(res);
  } catch (err) {
    if (controller.signal.aborted) return;
    if (!res.headersSent) return res.status(502).json({ error: `${err.code ? err.code + ': ' : ''}${err.message}` });
    res.destroy();
  }
}

app.get('/api/yt-stream/:videoId', handleYoutubeStreamRequest);
app.head('/api/yt-stream/:videoId', handleYoutubeStreamRequest);
app.get('/api/yt-sub/:assetId', handleYoutubeSubPlaylist);
app.head('/api/yt-sub/:assetId', handleYoutubeSubPlaylist);
app.get('/api/yt-sub-vtt/:assetId', handleYoutubeSubVtt);
app.head('/api/yt-sub-vtt/:assetId', handleYoutubeSubVtt);
app.get('/api/yt-fmp4/:assetId', handleYoutubeFmp4Playlist);
app.head('/api/yt-fmp4/:assetId', handleYoutubeFmp4Playlist);
app.get('/api/yt-range/:assetId', handleYoutubeRangeRequest);
app.head('/api/yt-range/:assetId', handleYoutubeRangeRequest);
app.get('/api/yt-seg/:assetId', handleYoutubeAssetRequest);
app.head('/api/yt-seg/:assetId', handleYoutubeAssetRequest);
// === SILTV YT-STREAM END ===

// === SILTV SUBTITLES UPLOAD START ===
const SUBTITLES_DIR = _ytPath.join(process.cwd(), 'uploads', 'subtitles');
const SUBTITLES_MAP_FILE = _ytPath.join(SUBTITLES_DIR, 'map.json');
try {
  _ytFs.mkdirSync(SUBTITLES_DIR, { recursive: true });
} catch {
  // Directory may already exist
}

let subMapCache = null;

function readSubMap() {
  if (subMapCache) return subMapCache;
  try {
    if (_ytFs.existsSync(SUBTITLES_MAP_FILE)) {
      const parsed = JSON.parse(_ytFs.readFileSync(SUBTITLES_MAP_FILE, 'utf8'));
      subMapCache = { byId: parsed.byId || {}, byUrl: parsed.byUrl || {} };
      return subMapCache;
    }
  } catch {
    // Fallback to empty subtitle map
  }
  subMapCache = { byId: {}, byUrl: {} };
  return subMapCache;
}

function writeSubMap(map) {
  subMapCache = { byId: map.byId || {}, byUrl: map.byUrl || {} };
  _ytFs.writeFileSync(SUBTITLES_MAP_FILE, JSON.stringify(subMapCache, null, 2), 'utf8');
}

function normSubMovieId(id) {
  return String(id || '')
    .trim()
    .replace(/^defm_/, '')
    .replace(/__.*$/, '');
}

function normSubMovieUrl(u) {
  return String(u || '').trim();
}

function lookupSubByUrl(byUrl, rawUrl) {
  const clean = normSubMovieUrl(rawUrl);
  if (!clean) return '';
  if (byUrl[clean]) return byUrl[clean];
  const noSlash = clean.replace(/\/+$/, '');
  if (noSlash && byUrl[noSlash]) return byUrl[noSlash];
  if (clean.startsWith('http://')) {
    const httpsVer = 'https://' + clean.slice(7);
    if (byUrl[httpsVer]) return byUrl[httpsVer];
  } else if (clean.startsWith('https://')) {
    const httpVer = 'http://' + clean.slice(8);
    if (byUrl[httpVer]) return byUrl[httpVer];
  }
  return '';
}

function srtToCleanVttServer(rawText) {
  let txt = String(rawText || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!txt.startsWith('WEBVTT')) {
    txt = txt
      .replace(/^\d+\s*\n(?=(\d{2}:\d{2}:\d{2},\d{3}\s*-->))/gm, '')
      .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
    txt = 'WEBVTT\n\n' + txt;
  }
  txt = txt.replace(
    /^(\d{2}:\d{2}(?::\d{2})?\.\d{3}\s*-->\s*\d{2}:\d{2}(?::\d{2})?\.\d{3})([^\n]*)$/gm,
    (_m, timing, rest) => (/line:|align:/i.test(rest) ? timing + rest : `${timing} line:82% position:50% align:center size:84%`)
  );
  return txt + '\n';
}

app.post('/api/subtitles/upload', requireAuth, requireAdmin, express.json({ limit: '5mb' }), (req, res) => {
  try {
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    const origName = String(req.body?.filename || 'subtitle.srt');
    if (!content.trim() || content.length > 4 * 1024 * 1024) {
      return res.status(400).json({ error: 'Fișier subtitrare gol sau prea mare (max 4MB).' });
    }
    const vtt = srtToCleanVttServer(content);
    const safeBase = origName.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40) || 'sub';
    const fileName = `${safeBase}_${Date.now().toString(36)}.vtt`;
    _ytFs.writeFileSync(_ytPath.join(SUBTITLES_DIR, fileName), vtt, 'utf8');
    return res.status(200).json({ url: `/api/subtitles/${fileName}`, fileName });
  } catch (err) {
    console.error('Subtitle upload error:', err.message);
    return res.status(500).json({ error: 'Eroare la salvarea subtitrării.' });
  }
});

app.post('/api/subtitles/bind', requireAuth, requireAdmin, express.json({ limit: '256kb' }), (req, res) => {
  try {
    const mid = normSubMovieId(req.body?.movieId);
    const murl = normSubMovieUrl(req.body?.movieUrl);
    const subUrl = String(req.body?.subtitleUrl || '').trim().slice(0, 1000);
    const map = readSubMap();
    if (subUrl) {
      if (mid) map.byId[mid] = subUrl;
      if (murl) map.byUrl[murl] = subUrl;
    } else {
      if (mid) delete map.byId[mid];
      if (murl) delete map.byUrl[murl];
    }
    writeSubMap(map);
    return res.status(200).json({ ok: true, url: subUrl });
  } catch (err) {
    console.error('Subtitle bind error:', err.message);
    return res.status(500).json({ error: 'Eroare salvare mapare subtitrare.' });
  }
});

app.get('/api/subtitles/lookup', (req, res) => {
  const clientIp = extractClientIp(req);
  if (!checkRateLimit(analyticsRateMap, `sub_lookup:${clientIp}`, 120, 60_000)) {
    return res.status(429).json({ error: 'Prea multe cereri.' });
  }
  const mid = normSubMovieId(req.query.movieId);
  const murl = normSubMovieUrl(req.query.url);
  const altUrl = normSubMovieUrl(req.query.altUrl);
  const map = readSubMap();
  const found =
    (mid && map.byId[mid]) ||
    lookupSubByUrl(map.byUrl, murl) ||
    lookupSubByUrl(map.byUrl, altUrl) ||
    '';
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ url: found });
});

app.get('/api/subtitles/:fileName', (req, res) => {
  const fileName = String(req.params.fileName || '').trim();
  if (!/^[a-zA-Z0-9._-]+\.vtt$/.test(fileName)) return res.status(400).end();
  const fullPath = _ytPath.join(SUBTITLES_DIR, fileName);
  if (!_ytFs.existsSync(fullPath)) return res.status(404).end();
  res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  return _ytFs.createReadStream(fullPath).pipe(res);
});
// === SILTV SUBTITLES UPLOAD END ===

// === SILTV -> ZONAFILME SYNC RELAY START ===
app.post('/api/admin/sync-zonafilme', requireAuth, requireAdmin, express.json({ limit: '10mb' }), async (req, res) => {
  const syncUrl = String(process.env.ZONAFILME_SYNC_URL || '').trim();
  if (!syncUrl) {
    return res.status(200).json({ ok: false, skipped: true, message: 'ZONAFILME_SYNC_URL nu este configurat.' });
  }

  const authHeader = String(req.headers.authorization || '').trim();
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    return res.status(401).json({ error: 'Token Firebase Admin necesar pentru sincronizare.' });
  }

  const incomingList = Array.isArray(req.body?.movies)
    ? req.body.movies.slice(0, 100)
    : req.body?.movie && typeof req.body.movie === 'object'
    ? [req.body.movie]
    : [];

  if (incomingList.length === 0) {
    return res.status(400).json({ error: 'Niciun film primit pentru sincronizare.' });
  }

  const subMap = readSubMap();
  const enrichedMovies = incomingList.map((m) => {
    const item = { ...m };
    const mid = normSubMovieId(item.id);
    const murl = normSubMovieUrl(item.url || item.watchUrl);
    const rawSubUrl =
      String(item.subtitleUrl || '').trim() ||
      (mid && subMap.byId[mid]) ||
      lookupSubByUrl(subMap.byUrl, murl) ||
      '';

    const localSubMatch = rawSubUrl.match(/^\/api\/subtitles\/([a-zA-Z0-9._-]+\.vtt)(?:\?.*)?$/);
    if (localSubMatch && localSubMatch[1]) {
      try {
        const fullSubPath = _ytPath.join(SUBTITLES_DIR, localSubMatch[1]);
        if (_ytFs.existsSync(fullSubPath)) {
          const buf = _ytFs.readFileSync(fullSubPath);
          if (buf.length > 0 && buf.length <= 4 * 1024 * 1024) {
            item.subtitleVttBase64 = buf.toString('base64');
            item.subtitleFilename = localSubMatch[1];
          }
        }
      } catch {
        // Non-fatal: sync movie even if subtitle file cannot be read
      }
    }
    return item;
  });

  try {
    const upstream = await fetch(syncUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeader,
      },
      body: JSON.stringify({ movies: enrichedMovies }),
      signal: AbortSignal.timeout(45_000),
    });
    const text = await upstream.text();
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { ok: false, error: text.slice(0, 200) };
    }
    return res.status(upstream.status).json(parsed);
  } catch (err) {
    console.error('ZonaFilme sync relay error:', err instanceof Error ? err.message : err);
    return res.status(502).json({ ok: false, error: 'Nu s-a putut contacta serverul ZonaFilme.' });
  }
});
// === SILTV -> ZONAFILME SYNC RELAY END ===

// === ZONAFILME -> SILTV SYNC RECEIVER START ===
function normSyncTitleKey(str) {
  return String(str || '')
    .replace(/[ăâĂÂ]/g, 'a')
    .replace(/[îÎ]/g, 'i')
    .replace(/[șşȘŞ]/g, 's')
    .replace(/[țţȚŢ]/g, 't')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function resolveSilTvGroupFromZonaFilme(genres, fallbackGroup) {
  const list = Array.isArray(genres) ? genres.map((g) => String(g || '').trim()).filter(Boolean) : [];
  const cartoonRe = /(?:^|[\s/&|-])(desen[e]?|desene\s+animate|animat[i]?[ei]?|cartoon[s]?|copii|kids|anime)(?:$|[\s/&|-])/i;
  for (const g of list) {
    const norm = normSyncTitleKey(g);
    if (cartoonRe.test(norm)) {
      return 'Desene';
    }
  }
  if (list.length > 0) {
    return list[0].slice(0, 120);
  }
  const fb = String(fallbackGroup || '').trim().slice(0, 120);
  return fb || 'Filme Online';
}

function cleanHttpUrlMax(raw, maxLen) {
  const s = String(raw || '').trim().slice(0, maxLen);
  if (!s) return '';
  return /^https?:\/\/.+/i.test(s) ? s : '';
}

async function writeSilTvDefaultMovie(docId, payload, bearerToken, exists) {
  if (hasServiceAccount && adminDb) {
    const data = { ...payload, updatedAt: admin.firestore.FieldValue.serverTimestamp() };
    try {
      await adminDb.doc(`defaultMovies/${docId}`).set(data);
      return;
    } catch (err) {
      if ('subtitleUrl' in data) {
        const retryData = { ...data };
        delete retryData.subtitleUrl;
        await adminDb.doc(`defaultMovies/${docId}`).set(retryData);
        return;
      }
      throw err;
    }
  }

  const commitWrite = async (dataObj) => {
    const fields = {};
    for (const [k, v] of Object.entries(dataObj)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    const docName = `projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DB_ID}/documents/defaultMovies/${docId}`;
    const writeOp = {
      update: { name: docName, fields },
      ...(exists === true ? { currentDocument: { exists: true } } : {}),
      updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
    };
    const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      FIREBASE_PROJECT_ID
    )}/databases/${encodeURIComponent(FIRESTORE_DB_ID)}/documents:commit`;
    const res = await fetch(commitUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}),
      },
      body: JSON.stringify({ writes: [writeOp] }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Firestore SilTV a refuzat salvarea (HTTP ${res.status}): ${errText.slice(0, 220)}`);
    }
  };

  try {
    await commitWrite(payload);
  } catch (err) {
    if ('subtitleUrl' in payload) {
      const retryPayload = { ...payload };
      delete retryPayload.subtitleUrl;
      await commitWrite(retryPayload);
      return;
    }
    throw err;
  }
}

async function listAllDefaultMoviesForSync(bearerToken) {
  if (hasServiceAccount && adminDb) {
    const snap = await adminDb.collection('defaultMovies').limit(1000).get();
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }

  const runQuery = async (structuredQuery, useAuth) => {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      FIREBASE_PROJECT_ID
    )}/databases/${encodeURIComponent(FIRESTORE_DB_ID)}/documents:runQuery`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(useAuth && bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}),
      },
      body: JSON.stringify({ structuredQuery }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    const rows = await res.json();
    if (!Array.isArray(rows)) return [];
    const list = [];
    for (const row of rows) {
      if (!row?.document?.name) continue;
      const parts = String(row.document.name).split('/');
      list.push({ id: parts[parts.length - 1], ...fromFirestoreDoc(row.document) });
    }
    return list;
  };

  // Primary: authenticated full collection query (returns both enabled & disabled movies)
  const allAuth = await runQuery({ from: [{ collectionId: 'defaultMovies' }], limit: 1000 }, true).catch(() => null);
  if (Array.isArray(allAuth) && allAuth.length > 0) return allAuth;

  // Fallback: public enabled movies query (guaranteed allowed by firestore.rules)
  const enabledOnly = await runQuery(
    {
      from: [{ collectionId: 'defaultMovies' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'enabled' },
          op: 'EQUAL',
          value: { booleanValue: true },
        },
      },
      limit: 1000,
    },
    Boolean(bearerToken)
  ).catch(() => null);
  if (Array.isArray(enabledOnly)) return enabledOnly;
  return [];
}

function scoreSilTvMovieRichness(m) {
  let score = 0;
  if (m?.rating && String(m.rating).trim()) score += 5;
  if (m?.plot && String(m.plot).trim().length > 25) score += 4;
  if (m?.cast && String(m.cast).trim()) score += 3;
  if (m?.duration && String(m.duration).trim()) score += 2;
  if (m?.poster && String(m.poster).includes('image.tmdb.org')) score += 3;
  else if (m?.poster && String(m.poster).trim()) score += 1;
  if (m?.trailerUrl && String(m.trailerUrl).trim()) score += 2;
  if (m?.subtitleUrl && String(m.subtitleUrl).trim()) score += 3;
  return score;
}

app.post('/api/admin/sync-from-zonafilme', requireAuth, requireAdmin, async (req, res) => {
  const authHeader = String(req.headers.authorization || '').trim();
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';

  if (!hasServiceAccount && !bearerToken) {
    return res.status(401).json({
      ok: false,
      error: 'Sincronizarea necesită autentificare Firebase Admin (Bearer ID Token).',
    });
  }

  const incomingList = Array.isArray(req.body?.movies)
    ? req.body.movies.slice(0, 100)
    : req.body?.movie && typeof req.body.movie === 'object'
    ? [req.body.movie]
    : [];

  if (incomingList.length === 0) {
    return res.status(400).json({ ok: false, error: 'Lipsește filmul pentru sincronizare.' });
  }

  const existingMovies = await listAllDefaultMoviesForSync(bearerToken);

  const byTitle = new Map();
  const byUrl = new Map();
  let maxOrder = -1;

  for (const m of existingMovies) {
    if (!m || !m.id) continue;
    const tKey = normSyncTitleKey(m.title);
    if (tKey) {
      if (!byTitle.has(tKey)) byTitle.set(tKey, []);
      byTitle.get(tKey).push(m);
    }
    const uKey = normSubMovieUrl(m.url);
    if (uKey) {
      if (!byUrl.has(uKey)) byUrl.set(uKey, []);
      byUrl.get(uKey).push(m);
    }
    const ord = Number(m.order);
    if (Number.isFinite(ord) && ord > maxOrder) maxOrder = ord;
  }

  let created = 0;
  let updated = 0;
  let skipped = 0;
  let subtitlesSynced = 0;
  let duplicatesRemoved = 0;
  const results = [];
  const errors = [];

  for (const raw of incomingList) {
    try {
      const title = String(raw?.title || '').trim().slice(0, 200);
      if (!title) {
        skipped += 1;
        continue;
      }
      const watchUrl = cleanHttpUrlMax(raw?.watchUrl || raw?.url, 2000);
      if (!watchUrl) {
        skipped += 1;
        errors.push(`${title}: lipsește linkul video (watchUrl).`);
        continue;
      }

      const titleKey = normSyncTitleKey(title);
      const urlKey = normSubMovieUrl(watchUrl);
      const matchedMap = new Map();
      for (const m of (titleKey && byTitle.get(titleKey)) || []) matchedMap.set(m.id, m);
      for (const m of (urlKey && byUrl.get(urlKey)) || []) matchedMap.set(m.id, m);
      const matchedList = Array.from(matchedMap.values());

      // Prefer keeping original mov_* doc ID so user watch progress/favorites remain intact
      matchedList.sort((a, b) => {
        const aOrig = String(a.id).startsWith('mov_') ? 1 : 0;
        const bOrig = String(b.id).startsWith('mov_') ? 1 : 0;
        if (bOrig !== aOrig) return bOrig - aOrig;
        return scoreSilTvMovieRichness(b) - scoreSilTvMovieRichness(a);
      });

      const existing = matchedList[0] || null;
      const duplicatesToRemove = matchedList.slice(1);

      const safeSlug =
        String(raw?.slug || titleKey || 'film')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 96) || 'film';
      // Deterministic ID prevents duplicate zf_* documents on repeated syncs
      const docId = existing ? String(existing.id) : `zf_${safeSlug}`;

      const genresArr = Array.isArray(raw?.genres)
        ? raw.genres.map((g) => String(g || '').trim()).filter(Boolean)
        : [];
      const resolvedGroup = resolveSilTvGroupFromZonaFilme(genresArr, existing?.group);
      const orderVal =
        existing && Number.isFinite(Number(existing.order)) ? Number(existing.order) : ++maxOrder;
      const enabled =
        typeof raw?.enabled === 'boolean'
          ? raw.enabled
          : String(raw?.status || 'publicat').toLowerCase() !== 'ciorna';

      // Save & bind subtitle if provided by ZonaFilme
      let subtitleUrl =
        matchedList.find((m) => m?.subtitleUrl)?.subtitleUrl
          ? String(matchedList.find((m) => m?.subtitleUrl).subtitleUrl).trim().slice(0, 1000)
          : '';
      let subtitleSynced = false;
      if (typeof raw?.subtitleVttBase64 === 'string' && raw.subtitleVttBase64.trim()) {
        try {
          const buf = Buffer.from(raw.subtitleVttBase64, 'base64');
          if (buf.length > 0 && buf.length <= 4 * 1024 * 1024) {
            const vttText = srtToCleanVttServer(buf.toString('utf8'));
            const fileName = `zf_${safeSlug.slice(0, 36)}_${Date.now().toString(36)}.vtt`;
            _ytFs.writeFileSync(_ytPath.join(SUBTITLES_DIR, fileName), vttText, 'utf8');
            subtitleUrl = `/api/subtitles/${fileName}`;
            const subMap = readSubMap();
            const mid = normSubMovieId(docId);
            const murl = normSubMovieUrl(watchUrl);
            if (mid) subMap.byId[mid] = subtitleUrl;
            if (murl) subMap.byUrl[murl] = subtitleUrl;
            writeSubMap(subMap);
            subtitleSynced = true;
          }
        } catch {
          // Non-fatal: sync movie even if subtitle file cannot be written
        }
      }

      const payload = {
        id: docId,
        title,
        group: resolvedGroup,
        url: watchUrl,
        enabled,
        order: orderVal,
      };

      const poster = cleanHttpUrlMax(raw?.posterUrl || raw?.poster, 2000);
      if (poster) payload.poster = poster;

      const yearNum = Number(raw?.year);
      if (Number.isFinite(yearNum) && yearNum >= 1888 && yearNum <= 2100) {
        payload.year = String(Math.trunc(yearNum)).slice(0, 20);
      } else if (typeof raw?.year === 'string' && raw.year.trim()) {
        payload.year = raw.year.trim().slice(0, 20);
      }

      const ratingNum = Number(raw?.rating);
      if (Number.isFinite(ratingNum) && ratingNum > 0) {
        payload.rating = ratingNum.toFixed(1).slice(0, 20);
      } else if (typeof raw?.rating === 'string' && raw.rating.trim()) {
        payload.rating = raw.rating.trim().slice(0, 20);
      }

      const durNum = Number(raw?.duration);
      if (Number.isFinite(durNum) && durNum > 0) {
        payload.duration = `${Math.trunc(durNum)} min`.slice(0, 40);
      } else if (typeof raw?.duration === 'string' && raw.duration.trim()) {
        payload.duration = raw.duration.trim().slice(0, 40);
      }

      const genreStr = (genresArr.length > 0 ? genresArr.join(', ') : String(raw?.genre || '')).trim().slice(0, 200);
      if (genreStr) payload.genre = genreStr;

      const plot = String(raw?.description || raw?.plot || '').trim().slice(0, 4000);
      if (plot) payload.plot = plot;

      const cast = String(raw?.cast || '').trim().slice(0, 1000);
      if (cast) payload.cast = cast;

      const director = String(raw?.director || '').trim().slice(0, 300);
      if (director) payload.director = director;

      const trailerUrl = cleanHttpUrlMax(raw?.trailerUrl, 500);
      if (trailerUrl) payload.trailerUrl = trailerUrl;

      if (subtitleUrl) payload.subtitleUrl = subtitleUrl;

      await writeSilTvDefaultMovie(docId, payload, bearerToken, Boolean(existing));

      // Remove any extra duplicate entries matched for this movie
      for (const dup of duplicatesToRemove) {
        if (!dup?.id || dup.id === docId) continue;
        try {
          await fsDeleteDoc(`defaultMovies/${dup.id}`, bearerToken);
          duplicatesRemoved += 1;
        } catch {
          // Non-fatal
        }
      }

      const action = existing ? 'updated' : 'created';
      if (action === 'created') created += 1;
      else updated += 1;
      if (subtitleSynced) subtitlesSynced += 1;

      const savedRef = { id: docId, title, url: watchUrl, group: resolvedGroup, order: orderVal };
      if (titleKey) byTitle.set(titleKey, [savedRef]);
      if (urlKey) byUrl.set(urlKey, [savedRef]);

      results.push({ id: docId, title, group: resolvedGroup, action, subtitleSynced });
    } catch (err) {
      errors.push(`${String(raw?.title || 'Film')}: ${err instanceof Error ? err.message : 'Eroare necunoscută'}`);
    }
  }

  const ok = results.length > 0;
  if (ok) {
    publicCache.invalidateAndRefresh({ bearerToken }).catch(() => {});
  }
  return res.status(ok ? 200 : 400).json({
    ok,
    created,
    updated,
    skipped,
    subtitlesSynced,
    duplicatesRemoved,
    results,
    errors,
    message:
      incomingList.length === 1 && ok
        ? `Filmul „${results[0].title}” a fost ${results[0].action === 'created' ? 'publicat' : 'actualizat'} și pe SilTV (${results[0].group})${results[0].subtitleSynced ? ' (+ subtitrare)' : ''}.`
        : `Sincronizare SilTV: ${created} adăugate, ${updated} actualizate${subtitlesSynced > 0 ? `, ${subtitlesSynced} subtitrări` : ''}${duplicatesRemoved > 0 ? `, ${duplicatesRemoved} duplicate șterse` : ''}${skipped > 0 ? `, ${skipped} omise` : ''}${errors.length > 0 ? `, ${errors.length} erori` : ''}.`,
  });
});

app.post('/api/admin/dedupe-movies', requireAuth, requireAdmin, async (req, res) => {
  const authHeader = String(req.headers.authorization || '').trim();
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  if (!hasServiceAccount && !bearerToken) {
    return res.status(401).json({ ok: false, error: 'Autentificare Firebase Admin necesară.' });
  }

  try {
    const allMovies = await listAllDefaultMoviesForSync(bearerToken);
    if (allMovies.length === 0) {
      return res.status(200).json({ ok: true, removed: 0, merged: 0, message: 'Nu s-au găsit filme.' });
    }

    // Group movies that share the same normalized title OR same normalized URL (union-find)
    const parent = new Map();
    const find = (id) => {
      let cur = id;
      while (parent.get(cur) !== cur) cur = parent.get(cur);
      return cur;
    };
    const union = (a, b) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent.set(rb, ra);
    };

    const byId = new Map();
    const titleOwner = new Map();
    const urlOwner = new Map();
    for (const m of allMovies) {
      if (!m?.id) continue;
      parent.set(m.id, m.id);
      byId.set(m.id, m);
      const tk = normSyncTitleKey(m.title);
      if (tk) {
        if (titleOwner.has(tk)) union(titleOwner.get(tk), m.id);
        else titleOwner.set(tk, m.id);
      }
      const uk = normSubMovieUrl(m.url);
      if (uk) {
        if (urlOwner.has(uk)) union(urlOwner.get(uk), m.id);
        else urlOwner.set(uk, m.id);
      }
    }

    const groups = new Map();
    for (const m of allMovies) {
      if (!m?.id) continue;
      const root = find(m.id);
      if (!groups.has(root)) groups.set(root, []);
      groups.get(root).push(m);
    }

    const subMap = readSubMap();
    let subMapDirty = false;
    let removed = 0;
    let merged = 0;

    for (const group of groups.values()) {
      if (group.length <= 1) continue;

      // Sort: prefer richest metadata (TMDB rating/poster/plot), break ties favoring original mov_* id
      const sorted = [...group].sort((a, b) => {
        const scoreDiff = scoreSilTvMovieRichness(b) - scoreSilTvMovieRichness(a);
        if (scoreDiff !== 0) return scoreDiff;
        const aOrig = String(a.id).startsWith('mov_') ? 1 : 0;
        const bOrig = String(b.id).startsWith('mov_') ? 1 : 0;
        return bOrig - aOrig;
      });

      // Keep original mov_* doc ID if present so user history stays valid, but merge richest metadata into it
      const keepDoc = group.find((m) => String(m.id).startsWith('mov_')) || sorted[0];
      const richest = sorted[0];

      // Resolve any subtitle bound to ANY doc in the duplicate group
      let bestSub = '';
      for (const item of sorted) {
        const cand =
          (item.subtitleUrl && String(item.subtitleUrl).trim()) ||
          subMap.byId[normSubMovieId(item.id)] ||
          lookupSubByUrl(subMap.byUrl, item.url) ||
          '';
        if (cand) {
          bestSub = cand;
          break;
        }
      }

      const mergedPayload = {
        id: keepDoc.id,
        title: String(richest.title || keepDoc.title || '').trim().slice(0, 200),
        group: String(richest.group || keepDoc.group || 'Filme Online').trim().slice(0, 120) || 'Filme Online',
        url: String(richest.url || keepDoc.url || '').trim().slice(0, 2000),
        enabled: group.some((g) => g.enabled !== false),
        order: Number.isFinite(Number(keepDoc.order)) ? Number(keepDoc.order) : 0,
      };
      const pickField = (k, maxLen) => {
        const val = sorted.map((x) => String(x?.[k] || '').trim()).find(Boolean) || '';
        if (val) mergedPayload[k] = val.slice(0, maxLen);
      };
      pickField('poster', 2000);
      pickField('year', 20);
      pickField('rating', 20);
      pickField('duration', 40);
      pickField('genre', 200);
      pickField('plot', 4000);
      pickField('cast', 1000);
      pickField('director', 300);
      pickField('trailerUrl', 500);
      if (bestSub) {
        mergedPayload.subtitleUrl = bestSub.slice(0, 1000);
        subMap.byId[normSubMovieId(keepDoc.id)] = bestSub;
        const uk = normSubMovieUrl(mergedPayload.url);
        if (uk) subMap.byUrl[uk] = bestSub;
        subMapDirty = true;
      }

      if (mergedPayload.title && mergedPayload.url) {
        await writeSilTvDefaultMovie(keepDoc.id, mergedPayload, bearerToken, true);
        merged += 1;
      }

      for (const item of group) {
        if (item.id === keepDoc.id) continue;
        try {
          await fsDeleteDoc(`defaultMovies/${item.id}`, bearerToken);
          removed += 1;
        } catch {
          // Non-fatal
        }
      }
    }

    if (subMapDirty) writeSubMap(subMap);
    if (removed > 0 || merged > 0) {
      publicCache.invalidateAndRefresh({ bearerToken }).catch(() => {});
    }

    return res.status(200).json({
      ok: true,
      merged,
      removed,
      message:
        removed > 0
          ? `Curățare finalizată: ${removed} duplicate șterse și ${merged} filme unite (cu datele TMDB și subtitrările păstrate).`
          : 'Catalogul este deja curat — nu există filme duplicate.',
    });
  } catch (err) {
    console.error('Dedupe movies error:', err instanceof Error ? err.message : err);
    return res.status(500).json({ ok: false, error: 'Eroare la curățarea duplicatelor.' });
  }
});
// === ZONAFILME -> SILTV SYNC RECEIVER END ===

// === SILTV ADMIN TMDB METADATA API START ===
const SILTV_TMDB_BASE = 'https://api.themoviedb.org/3';
const SILTV_TMDB_IMG = 'https://image.tmdb.org/t/p/w500';
const SILTV_TMDB_GENRE_MAP = {
  28: 'Acțiune',
  12: 'Aventură',
  16: 'Animație',
  35: 'Comedie',
  80: 'Crimă',
  99: 'Documentar',
  18: 'Dramă',
  10751: 'Familie',
  14: 'Fantezie',
  36: 'Istoric',
  27: 'Horror',
  10402: 'Muzical',
  9648: 'Mister',
  10749: 'Romantic',
  878: 'SF',
  10770: 'Film TV',
  53: 'Thriller',
  10752: 'Război',
  37: 'Western',
  10759: 'Acțiune',
  10762: 'Familie',
  10765: 'SF',
  10766: 'Dramă',
  10768: 'Război',
};

function extractSilTvTmdbId(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) return trimmed;
  const m = trimmed.match(/themoviedb\.org\/(movie|tv)\/(\d+)/i);
  return m && m[2] ? m[2] : null;
}

async function fetchSilTvTmdb(apiPath, apiKey) {
  const isBearer = apiKey.startsWith('eyJ') && apiKey.length > 60;
  const sep = apiPath.includes('?') ? '&' : '?';
  const url = isBearer
    ? `${SILTV_TMDB_BASE}${apiPath}`
    : `${SILTV_TMDB_BASE}${apiPath}${sep}api_key=${encodeURIComponent(apiKey)}`;
  const headers = { Accept: 'application/json' };
  if (isBearer) headers.Authorization = `Bearer ${apiKey}`;
  return fetch(url, { headers, signal: AbortSignal.timeout(12_000) });
}

async function translateSilTvEnToRo(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const chunks = [];
  const sentences = clean.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [clean];
  let cur = '';
  for (const s of sentences) {
    const part = s.trim();
    if (!part) continue;
    if ((cur ? `${cur} ${part}` : part).length <= 450) {
      cur = cur ? `${cur} ${part}` : part;
    } else {
      if (cur) chunks.push(cur);
      cur = part.length <= 450 ? part : part.slice(0, 450);
    }
  }
  if (cur) chunks.push(cur);
  const out = [];
  for (const chunk of chunks) {
    try {
      const r = await fetch(
        `https://api.mymemory.translated.net/get?q=${encodeURIComponent(chunk)}&langpair=en|ro`,
        { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6_000) }
      );
      if (r.ok) {
        const d = await r.json();
        const t = d?.responseData?.translatedText?.trim();
        if (d?.responseStatus === 200 && !d?.quotaFinished && t) {
          out.push(t);
          continue;
        }
      }
    } catch {
      // keep original chunk
    }
    out.push(chunk);
  }
  return out.join(' ').trim() || clean;
}

function pickSilTvYoutubeTrailer(videos) {
  if (!Array.isArray(videos)) return '';
  const yt = videos.filter((v) => String(v?.site || '').toLowerCase() === 'youtube' && v?.key);
  if (yt.length === 0) return '';
  const best =
    yt.find((v) => v.type === 'Trailer' && v.official) ||
    yt.find((v) => v.type === 'Trailer') ||
    yt.find((v) => v.type === 'Teaser') ||
    yt[0];
  return best?.key ? `https://www.youtube.com/watch?v=${best.key}` : '';
}

app.get('/api/admin/tmdb', requireAuth, requireAdmin, async (req, res) => {
  const clientIp = extractClientIp(req);
  if (!checkRateLimit(analyticsRateMap, `admin_tmdb:${clientIp}`, 180, 60_000)) {
    return res.status(429).json({ error: 'Prea multe cereri către TMDB. Încearcă peste câteva secunde.' });
  }

  const apiKey = String(process.env.TMDB_API_KEY || process.env.VITE_TMDB_API_KEY || '').trim();
  if (!apiKey || apiKey === 'CHEIA_TA_TMDB') {
    return res.status(500).json({ error: 'Cheia TMDB_API_KEY nu este configurată pe serverul SilTV.' });
  }

  const input = String(req.query.input || '').trim();
  const queryTitle = String(req.query.query || '').trim();
  const queryYear = String(req.query.year || '').trim();
  const mediaTypeParam = String(req.query.mediaType || '').trim().toLowerCase();
  const isTv = mediaTypeParam === 'tv' || /themoviedb\.org\/tv\/\d+/i.test(input);
  const kind = isTv ? 'tv' : 'movie';
  const yearKey = isTv ? 'first_air_date_year' : 'year';
  let tmdbId = extractSilTvTmdbId(input);

  try {
    if (!tmdbId && queryTitle) {
      const candidates = Array.from(
        new Set(
          [
            queryTitle.replace(/\(\d{4}\)/g, '').trim(),
            (queryTitle.split(/\s+[-–—:]\s+/)[0] || '').replace(/\(\d{4}\)/g, '').trim(),
          ].filter((c) => c.length >= 2)
        )
      );
      const parsedYear = /^\d{4}$/.test(queryYear) ? queryYear : '';

      for (const candidate of candidates) {
        if (parsedYear) {
          const r1 = await fetchSilTvTmdb(
            `/search/${kind}?query=${encodeURIComponent(candidate)}&language=ro-RO&include_adult=false&${yearKey}=${encodeURIComponent(parsedYear)}`,
            apiKey
          );
          if (r1.ok) {
            const d1 = await r1.json();
            if (d1?.results?.[0]?.id) {
              tmdbId = String(d1.results[0].id);
              break;
            }
          }
        }
        const r2 = await fetchSilTvTmdb(
          `/search/${kind}?query=${encodeURIComponent(candidate)}&language=ro-RO&include_adult=false`,
          apiKey
        );
        if (r2.ok) {
          const d2 = await r2.json();
          if (d2?.results?.[0]?.id) {
            tmdbId = String(d2.results[0].id);
            break;
          }
        }
      }
    }

    if (!tmdbId) {
      return res.status(queryTitle ? 404 : 400).json({
        error: queryTitle
          ? `Nu a fost găsit niciun titlu pe TMDB pentru „${queryTitle}”.`
          : 'Introdu un titlu de film, un ID TMDB sau un link themoviedb.org.',
      });
    }

    const roRes = await fetchSilTvTmdb(
      `/${kind}/${tmdbId}?language=ro-RO&append_to_response=credits,videos`,
      apiKey
    );
    if (roRes.status === 401) {
      return res.status(401).json({ error: 'Cheia API TMDB este invalidă sau expirată.' });
    }
    if (roRes.status === 429) {
      return res.status(429).json({ error: 'Limita TMDB a fost atinsă temporar. Încearcă din nou.' });
    }
    if (!roRes.ok) {
      return res.status(roRes.status === 404 ? 404 : 502).json({
        error: `Eroare la preluarea datelor din TMDB (HTTP ${roRes.status}).`,
      });
    }

    const roData = await roRes.json();
    let plot = String(roData?.overview || '').trim();
    let trailerUrl = pickSilTvYoutubeTrailer(roData?.videos?.results);

    if (!plot || !trailerUrl) {
      const enRes = await fetchSilTvTmdb(
        `/${kind}/${tmdbId}?language=en-US&append_to_response=videos`,
        apiKey
      );
      if (enRes.ok) {
        const enData = await enRes.json();
        if (!plot && enData?.overview) {
          plot = await translateSilTvEnToRo(enData.overview);
        }
        if (!trailerUrl) {
          trailerUrl = pickSilTvYoutubeTrailer(enData?.videos?.results);
        }
      }
    }

    const dateStr = String((isTv ? roData?.first_air_date : roData?.release_date) || '');
    const year = /^\d{4}/.test(dateStr) ? dateStr.slice(0, 4) : '';
    const genres = Array.from(
      new Set(
        (Array.isArray(roData?.genres) ? roData.genres : [])
          .map((g) => SILTV_TMDB_GENRE_MAP[g.id] || g.name)
          .filter(Boolean)
      )
    ).slice(0, 8);
    const cast = (Array.isArray(roData?.credits?.cast) ? roData.credits.cast : [])
      .slice(0, 8)
      .map((c) => String(c?.name || '').trim())
      .filter(Boolean)
      .join(', ');
    const director = (Array.isArray(roData?.credits?.crew) ? roData.credits.crew : [])
      .filter((c) => c?.job === 'Director' && c?.name)
      .map((c) => String(c.name).trim())
      .slice(0, 3)
      .join(', ');
    const ratingVal =
      typeof roData?.vote_average === 'number' && roData.vote_average > 0
        ? (Math.round(roData.vote_average * 10) / 10).toFixed(1)
        : '';
    const runtimeMin = isTv
      ? Array.isArray(roData?.episode_run_time) && roData.episode_run_time[0] > 0
        ? Math.trunc(roData.episode_run_time[0])
        : 0
      : typeof roData?.runtime === 'number' && roData.runtime > 0
      ? Math.trunc(roData.runtime)
      : 0;
    const duration = runtimeMin > 0 ? `${runtimeMin} min` : '';
    const title = String(
      (isTv ? roData?.name || roData?.original_name : roData?.title || roData?.original_title) || ''
    ).trim();
    const poster = roData?.poster_path ? `${SILTV_TMDB_IMG}${roData.poster_path}` : '';

    return res.status(200).json({
      tmdbId: String(roData?.id || tmdbId),
      title: title.slice(0, 200),
      year,
      rating: ratingVal,
      duration,
      genres,
      genre: genres.join(', ').slice(0, 200),
      plot: plot.slice(0, 4000),
      cast: cast.slice(0, 1000),
      director: director.slice(0, 300),
      poster: poster.slice(0, 2000),
      trailerUrl: trailerUrl.slice(0, 500),
    });
  } catch (err) {
    console.error('SilTV TMDB fetch error:', err instanceof Error ? err.message : err);
    return res.status(500).json({ error: 'Eroare de rețea la comunicarea cu TMDB.' });
  }
});
// === SILTV ADMIN TMDB METADATA API END ===

// === SILTV LIVE SUPPORT CHAT API START ===
const CHAT_DATA_FILE = _ytPath.join(__dirname, 'data', 'private-chats.json');
const CHAT_BOT_UA_RE =
  /googlebot|google-extended|bingbot|msnbot|gptbot|oai-searchbot|chatgpt-user|claudebot|anthropic-ai|perplexitybot|applebot|yandex|baiduspider|duckduckbot|semrush|ahrefs|mj12bot|dotbot|facebookexternalhit|facebot|twitterbot|linkedinbot|whatsapp|telegrambot|discordbot|slackbot|headlesschrome|headless|phantomjs|selenium|puppeteer|playwright|webdriver|curl\/|wget\/|python-requests|python-urllib|go-http-client|node-fetch|undici|axios\/|uptimerobot|pingdom|lighthouse|pagespeed|\bbots?\b|\bcrawler\b|\bspider\b|\bscraper\b/i;

let chatStoreCache = null;

function readChatStore() {
  if (chatStoreCache) return chatStoreCache;
  try {
    if (_ytFs.existsSync(CHAT_DATA_FILE)) {
      const parsed = JSON.parse(_ytFs.readFileSync(CHAT_DATA_FILE, 'utf8'));
      if (parsed && parsed.threads && typeof parsed.threads === 'object') {
        chatStoreCache = { version: 1, threads: parsed.threads };
        return chatStoreCache;
      }
    }
  } catch {
    // Fallback to clean store
  }
  chatStoreCache = { version: 1, threads: {} };
  return chatStoreCache;
}

function writeChatStore(store) {
  // Prune to at most 300 newest threads and 100 messages per thread
  const entries = Object.entries(store.threads || {});
  if (entries.length > 300) {
    entries.sort((a, b) => (b[1]?.lastMessageAt || 0) - (a[1]?.lastMessageAt || 0));
    store.threads = Object.fromEntries(entries.slice(0, 300));
  }
  for (const t of Object.values(store.threads)) {
    if (Array.isArray(t.messages) && t.messages.length > 100) {
      t.messages = t.messages.slice(-100);
    }
  }
  chatStoreCache = store;
  try {
    _ytFs.mkdirSync(_ytPath.dirname(CHAT_DATA_FILE), { recursive: true });
    const tmpPath = `${CHAT_DATA_FILE}.tmp-${process.pid}-${Date.now()}`;
    _ytFs.writeFileSync(tmpPath, JSON.stringify(store), { encoding: 'utf8', mode: 0o600 });
    _ytFs.renameSync(tmpPath, CHAT_DATA_FILE);
  } catch (err) {
    console.error('Chat store write error:', err?.message || err);
  }
}

function isChatBotRequest(req) {
  const ua = String(req.headers['user-agent'] || '').trim();
  if (!ua || ua.length < 15) return true;
  if (CHAT_BOT_UA_RE.test(ua)) return true;
  if (!/^(mozilla|opera)\//i.test(ua)) return true;
  return false;
}

function sanitizeChatThreadId(raw) {
  const clean = String(raw || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 96);
  return clean.length >= 4 ? clean : '';
}

async function resolveChatParticipant(req) {
  const token = extractToken(req);
  if (token) {
    try {
      const decoded = await verifyFirebaseIdToken(token);
      const email = String(decoded.email || '').trim().slice(0, 254);
      const name =
        String(decoded.name || email.split('@')[0] || 'Utilizator')
          .trim()
          .slice(0, 80) || 'Utilizator';
      return {
        threadId: decoded.uid,
        uid: decoded.uid,
        isGuest: false,
        name,
        email,
      };
    } catch {
      // Fall through to guest visitor id if token expired
    }
  }

  const rawVisitor = String(req.headers['x-chat-visitor-id'] || req.query.visitorId || req.body?.visitorId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 48);
  if (rawVisitor.length < 8) return null;
  const guestId = `guest_${rawVisitor}`;
  return {
    threadId: guestId,
    uid: guestId,
    isGuest: true,
    name: 'Vizitator',
    email: '',
  };
}

function toThreadSummary(thread) {
  return {
    userId: thread.userId,
    userName: thread.userName || 'Vizitator',
    userEmail: thread.userEmail || '',
    isGuest: Boolean(thread.isGuest),
    lastMessage: thread.lastMessage || '',
    lastSenderUid: thread.lastSenderUid || '',
    lastSenderIsAdmin: Boolean(thread.lastSenderIsAdmin),
    unreadByAdmin: Boolean(thread.unreadByAdmin),
    unreadByUser: Boolean(thread.unreadByUser),
    lastMessageAt: Number(thread.lastMessageAt || 0),
    messageCount: Array.isArray(thread.messages) ? thread.messages.length : 0,
  };
}

app.get('/api/chat/my', async (req, res) => {
  const clientIp = extractClientIp(req);
  if (!checkRateLimit(analyticsRateMap, `chat_my:${clientIp}`, 120, 60_000)) {
    return res.status(429).json({ error: 'Prea multe cereri.' });
  }
  if (isChatBotRequest(req)) {
    return res.status(200).json({ isBot: true, thread: null, messages: [] });
  }

  const participant = await resolveChatParticipant(req);
  if (!participant) {
    return res.status(200).json({ isBot: false, thread: null, messages: [] });
  }

  const store = readChatStore();
  const thread = store.threads[participant.threadId] || null;
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({
    isBot: false,
    thread: thread ? toThreadSummary(thread) : null,
    messages: thread && Array.isArray(thread.messages) ? thread.messages : [],
  });
});

app.post('/api/chat/send', express.json({ limit: '32kb' }), async (req, res) => {
  const clientIp = extractClientIp(req);
  if (!checkRateLimit(analyticsRateMap, `chat_send:${clientIp}`, 25, 60_000)) {
    return res.status(429).json({ error: 'Prea multe mesaje trimise. Încearcă peste câteva secunde.' });
  }
  if (isChatBotRequest(req)) {
    return res.status(403).json({ error: 'Acces nepermis.' });
  }

  const participant = await resolveChatParticipant(req);
  if (!participant) {
    return res.status(400).json({ error: 'Identificator sesiune chat invalid.' });
  }

  const text = String(req.body?.text || '').replace(/\r\n/g, '\n').trim().slice(0, 500);
  if (!text) {
    return res.status(400).json({ error: 'Scrie un mesaj înainte de a trimite.' });
  }

  const providedName = String(req.body?.authorName || '').trim().slice(0, 80);
  const authorName = participant.isGuest
    ? providedName || 'Vizitator'
    : participant.name || providedName || 'Utilizator';

  const now = Date.now();
  const store = readChatStore();
  const existing = store.threads[participant.threadId] || {
    userId: participant.threadId,
    userName: authorName,
    userEmail: participant.email || '',
    isGuest: participant.isGuest,
    lastMessage: '',
    lastSenderUid: '',
    lastSenderIsAdmin: false,
    unreadByAdmin: false,
    unreadByUser: false,
    lastMessageAt: now,
    messages: [],
  };

  const msg = {
    id: `m_${now}_${Math.random().toString(36).slice(2, 7)}`,
    uid: participant.uid,
    authorName,
    text,
    isAdmin: false,
    createdAt: now,
  };

  existing.userName = authorName;
  if (participant.email) existing.userEmail = participant.email;
  existing.isGuest = participant.isGuest;
  existing.lastMessage = text;
  existing.lastSenderUid = participant.uid;
  existing.lastSenderIsAdmin = false;
  existing.unreadByAdmin = true;
  existing.unreadByUser = false;
  existing.lastMessageAt = now;
  existing.messages = [...(Array.isArray(existing.messages) ? existing.messages : []), msg];

  store.threads[participant.threadId] = existing;
  writeChatStore(store);

  return res.status(200).json({
    ok: true,
    thread: toThreadSummary(existing),
    message: msg,
  });
});

app.post('/api/chat/read', express.json({ limit: '16kb' }), async (req, res) => {
  const clientIp = extractClientIp(req);
  if (!checkRateLimit(analyticsRateMap, `chat_read:${clientIp}`, 60, 60_000)) {
    return res.status(429).json({ error: 'Prea multe cereri.' });
  }
  if (isChatBotRequest(req)) {
    return res.status(200).json({ ok: true });
  }
  const participant = await resolveChatParticipant(req);
  if (!participant) return res.status(200).json({ ok: true });

  const store = readChatStore();
  const existing = store.threads[participant.threadId];
  if (existing && existing.unreadByUser) {
    existing.unreadByUser = false;
    writeChatStore(store);
  }
  return res.status(200).json({ ok: true });
});

app.delete('/api/chat/message', express.json({ limit: '16kb' }), async (req, res) => {
  const clientIp = extractClientIp(req);
  if (!checkRateLimit(analyticsRateMap, `chat_del:${clientIp}`, 30, 60_000)) {
    return res.status(429).json({ error: 'Prea multe cereri.' });
  }
  const participant = await resolveChatParticipant(req);
  const messageId = String(req.body?.messageId || '').trim();
  if (!participant || !messageId) {
    return res.status(400).json({ error: 'Parametri invalizi.' });
  }

  const store = readChatStore();
  const thread = store.threads[participant.threadId];
  if (thread && Array.isArray(thread.messages)) {
    const before = thread.messages.length;
    thread.messages = thread.messages.filter((m) => !(m.id === messageId && m.uid === participant.uid));
    if (thread.messages.length !== before) {
      const last = thread.messages[thread.messages.length - 1];
      thread.lastMessage = last ? last.text : '';
      thread.lastMessageAt = last ? last.createdAt : thread.lastMessageAt;
      writeChatStore(store);
    }
  }
  return res.status(200).json({ ok: true });
});

app.get('/api/admin/chat/threads', requireAuth, requireAdmin, (req, res) => {
  const store = readChatStore();
  const threads = Object.values(store.threads || {})
    .map(toThreadSummary)
    .sort((a, b) => (b.lastMessageAt || 0) - (a.lastMessageAt || 0));

  const requestedId = sanitizeChatThreadId(req.query.threadId);
  const activeThread = requestedId ? store.threads[requestedId] || null : null;

  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({
    threads,
    messages: activeThread && Array.isArray(activeThread.messages) ? activeThread.messages : [],
  });
});

app.post('/api/admin/chat/reply', requireAuth, requireAdmin, express.json({ limit: '32kb' }), (req, res) => {
  const threadId = sanitizeChatThreadId(req.body?.threadId);
  const text = String(req.body?.text || '').replace(/\r\n/g, '\n').trim().slice(0, 500);
  if (!threadId || !text) {
    return res.status(400).json({ error: 'Lipsește destinatarul sau mesajul.' });
  }

  const now = Date.now();
  const store = readChatStore();
  const existing = store.threads[threadId] || {
    userId: threadId,
    userName: String(req.body?.targetName || 'Utilizator').trim().slice(0, 80) || 'Utilizator',
    userEmail: String(req.body?.targetEmail || '').trim().slice(0, 254),
    isGuest: threadId.startsWith('guest_'),
    lastMessage: '',
    lastSenderUid: '',
    lastSenderIsAdmin: true,
    unreadByAdmin: false,
    unreadByUser: true,
    lastMessageAt: now,
    messages: [],
  };

  const msg = {
    id: `m_${now}_${Math.random().toString(36).slice(2, 7)}`,
    uid: req.user?.uid || 'admin',
    authorName: 'Admin',
    text,
    isAdmin: true,
    createdAt: now,
  };

  existing.lastMessage = text;
  existing.lastSenderUid = msg.uid;
  existing.lastSenderIsAdmin = true;
  existing.unreadByAdmin = false;
  existing.unreadByUser = true;
  existing.lastMessageAt = now;
  existing.messages = [...(Array.isArray(existing.messages) ? existing.messages : []), msg];

  store.threads[threadId] = existing;
  writeChatStore(store);

  return res.status(200).json({
    ok: true,
    thread: toThreadSummary(existing),
    message: msg,
  });
});

app.post('/api/admin/chat/read', requireAuth, requireAdmin, express.json({ limit: '16kb' }), (req, res) => {
  const threadId = sanitizeChatThreadId(req.body?.threadId);
  if (!threadId) return res.status(400).json({ error: 'threadId invalid.' });
  const store = readChatStore();
  const thread = store.threads[threadId];
  if (thread && thread.unreadByAdmin) {
    thread.unreadByAdmin = false;
    writeChatStore(store);
  }
  return res.status(200).json({ ok: true });
});

app.delete('/api/admin/chat/message', requireAuth, requireAdmin, express.json({ limit: '16kb' }), (req, res) => {
  const threadId = sanitizeChatThreadId(req.body?.threadId);
  const messageId = String(req.body?.messageId || '').trim();
  if (!threadId || !messageId) return res.status(400).json({ error: 'Parametri invalizi.' });

  const store = readChatStore();
  const thread = store.threads[threadId];
  if (thread && Array.isArray(thread.messages)) {
    thread.messages = thread.messages.filter((m) => m.id !== messageId);
    const last = thread.messages[thread.messages.length - 1];
    thread.lastMessage = last ? last.text : '';
    thread.lastMessageAt = last ? last.createdAt : thread.lastMessageAt;
    writeChatStore(store);
  }
  return res.status(200).json({ ok: true });
});

app.delete('/api/admin/chat/thread', requireAuth, requireAdmin, express.json({ limit: '16kb' }), (req, res) => {
  const threadId = sanitizeChatThreadId(req.body?.threadId);
  if (!threadId) return res.status(400).json({ error: 'threadId invalid.' });
  const store = readChatStore();
  if (store.threads[threadId]) {
    delete store.threads[threadId];
    writeChatStore(store);
  }
  return res.status(200).json({ ok: true });
});
// === SILTV LIVE SUPPORT CHAT API END ===






// --- Dedicated XMLTV EPG Fetch & Gunzip Cache Endpoint (/api/epg?url=...) ---
const epgCache = new Map(); // url -> { xmlBuffer: Buffer, fetchedAt: number }
const EPG_CACHE_TTL_MS = 30 * 60_000;
const EPG_MAX_COMPRESSED_BYTES = 20 * 1024 * 1024;
const EPG_MAX_UNCOMPRESSED_BYTES = 55 * 1024 * 1024;

app.get('/api/epg', requirePlayerAccess, async (req, res) => {
  const targetUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
  if (!targetUrl) {
    return res.status(400).json({ error: 'Parametrul url lipsește.' });
  }

  try {
    const { limits, features } = await getServerConfigs(req.idToken);
    if (features.maintenanceMode && !req.isAdminUser) {
      return res.status(503).json({ error: features.maintenanceMessage || 'Server în mentenanță.' });
    }
    if (features.epg === false && !req.isAdminUser) {
      return res.status(403).json({ error: 'Ghidul TV (EPG) este dezactivat de administrator.' });
    }

    const rateKey = req.rateKey || req.user?.uid || `ip:${extractClientIp(req)}`;
    if (!checkRateLimit(proxyRateMap, `epg:${rateKey}`, 30, 60_000)) {
      return res.status(429).json({ error: 'Prea multe cereri EPG. Încearcă peste un minut.' });
    }

    const now = Date.now();
    const cached = epgCache.get(targetUrl);
    if (!forceRefresh && cached && now - cached.fetchedAt < EPG_CACHE_TTL_MS) {
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.setHeader('X-EPG-Cache', 'HIT');
      return res.send(cached.xmlBuffer);
    }

    const epgLimits = {
      ...limits,
      proxyTimeoutMs: Math.max(Number(limits.proxyTimeoutMs || 15000), 25000),
    };

    const { res: upstream } = await fetchWithSafeRedirects(
      targetUrl,
      {
        method: 'GET',
        headers: {
          'User-Agent': limits.proxyUserAgent || 'SilTV-Player/1.0',
          Accept: 'application/xml, text/xml, application/gzip, */*',
        },
      },
      epgLimits
    );

    if (!upstream.ok) {
      return res.status(upstream.status).json({
        error: `Sursa EPG a răspuns cu codul HTTP ${upstream.status}.`,
      });
    }

    if (!upstream.body) {
      return res.status(502).json({ error: 'Sursa EPG a returnat un răspuns gol.' });
    }

    const chunks = [];
    let totalBytes = 0;
    const reader = upstream.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > EPG_MAX_UNCOMPRESSED_BYTES) {
        reader.cancel().catch(() => {});
        return res.status(413).json({ error: 'Fișierul EPG depășește dimensiunea maximă permisă.' });
      }
      chunks.push(Buffer.from(value));
    }

    let rawBuffer = Buffer.concat(chunks);
    const isGzipMagic = rawBuffer.length >= 2 && rawBuffer[0] === 0x1f && rawBuffer[1] === 0x8b;
    if (isGzipMagic) {
      if (rawBuffer.length > EPG_MAX_COMPRESSED_BYTES) {
        return res.status(413).json({ error: 'Arhiva EPG depășește limita permisă.' });
      }
      try {
        rawBuffer = zlib.gunzipSync(rawBuffer, { maxOutputLength: EPG_MAX_UNCOMPRESSED_BYTES });
      } catch {
        return res.status(502).json({ error: 'Arhiva EPG (.xml.gz) nu a putut fi decomprimată.' });
      }
    }

    // Sanity check that the response looks like XMLTV
    const preview = rawBuffer.subarray(0, 1024).toString('utf8');
    if (!preview.includes('<tv') && !preview.includes('<programme') && !preview.includes('<channel') && !preview.includes('<?xml')) {
      return res.status(422).json({ error: 'Sursa accesată nu conține un fișier XMLTV valid.' });
    }

    // Cache up to 2 recent EPG feeds in memory to make mobile & repeat loads instant
    if (epgCache.size >= 2) {
      const oldestKey = epgCache.keys().next().value;
      if (oldestKey) epgCache.delete(oldestKey);
    }
    epgCache.set(targetUrl, { xmlBuffer: rawBuffer, fetchedAt: now });

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=1800');
    res.setHeader('X-EPG-Cache', 'MISS');
    return res.send(rawBuffer);
  } catch (err) {
    const safeUrl = redactUrl(targetUrl);
    console.error('EPG fetch error:', err.message, 'url=', safeUrl);
    const status = err.message.includes('SSRF') || err.message.includes('blocat') ? 403 : 502;
    return res.status(status).json({ error: err.message || 'Eroare la descărcarea ghidului EPG.' });
  }
});

const checkRateMap = new Map();

app.post('/api/channels/check', requirePlayerAccess, async (req, res) => {
  try {
    const rateKey = req.rateKey || req.user?.uid || `ip:${req.ip || 'unknown'}`;
    if (!checkRateLimit(checkRateMap, rateKey, 60, 60_000)) {
      return res.status(429).json({ error: 'Prea multe cereri de verificare. Încearcă peste un minut.' });
    }

    const rawChannels = Array.isArray(req.body?.channels) ? req.body.channels : [];
    const batch = rawChannels
      .filter((c) => c && typeof c.id === 'string' && typeof c.url === 'string')
      .slice(0, 25);

    if (batch.length === 0) {
      return res.json({ results: {} });
    }

    const { limits } = await getServerConfigs(req.idToken);
    const checkLimits = {
      ...limits,
      proxyTimeoutMs: Math.min(Number(limits.proxyTimeoutMs || 15000), 6000),
    };
    const userAgent = limits.proxyUserAgent || 'SilTV-Player/1.0';

    const results = {};
    let cursor = 0;
    const concurrency = Math.min(6, batch.length);

    const checkOne = async (item) => {
      const checkedAt = Date.now();
      const targetUrl = item.url.trim();
      if (!/^https?:\/\//i.test(targetUrl)) {
        results[item.id] = {
          status: 'offline',
          checkedAt,
          error: 'Protocol nesuportat în browser.',
        };
        return;
      }

      try {
        const { res: upstream } = await fetchWithSafeRedirects(
          targetUrl,
          {
            method: 'GET',
            headers: {
              'User-Agent': userAgent,
              Accept: '*/*',
              Range: 'bytes=0-2047',
            },
          },
          checkLimits
        );

        const ct = (upstream.headers.get('content-type') || '').toLowerCase();
        if (!upstream.ok && upstream.status !== 206) {
          upstream.body?.cancel().catch(() => {});
          results[item.id] = {
            status: 'offline',
            httpStatus: upstream.status,
            checkedAt,
            error: `HTTP ${upstream.status}`,
          };
          return;
        }

        const reader = upstream.body?.getReader();
        const firstChunk = reader ? await reader.read() : { value: new Uint8Array() };
        reader?.cancel().catch(() => {});

        const sample = new TextDecoder().decode((firstChunk.value || new Uint8Array()).slice(0, 256));
        const looksLikeHtml = ct.includes('text/html') || /^\s*(<!doctype|<html)/i.test(sample);
        if (looksLikeHtml) {
          results[item.id] = {
            status: 'offline',
            httpStatus: upstream.status,
            checkedAt,
            error: 'Răspuns HTML în loc de stream.',
          };
          return;
        }

        results[item.id] = {
          status: 'online',
          httpStatus: upstream.status,
          checkedAt,
        };
      } catch (err) {
        results[item.id] = {
          status: 'offline',
          checkedAt,
          error: err?.message ? String(err.message).slice(0, 120) : 'Stream inaccesibil.',
        };
      }
    };

    const workers = Array.from({ length: concurrency }, async () => {
      while (cursor < batch.length) {
        const idx = cursor++;
        await checkOne(batch[idx]);
      }
    });
    await Promise.all(workers);

    return res.json({ results });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Eroare la verificarea canalelor.' });
  }
});

// --- Admin API Routes (/api/admin/*) ---
async function writeAuditLog(req, action, target, oldValue, newValue) {
  try {
  const logId = `log_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  await fsSetDoc(
    `auditLogs/${logId}`,
    {
      id: logId,
      actorUid: req.user.uid,
      actorEmail: req.user.email || '',
      action: String(action).slice(0, 120),
      target: String(target).slice(0, 200),
      oldValue: oldValue !== undefined ? JSON.stringify(oldValue).slice(0, 3900) : '',
      newValue: newValue !== undefined ? JSON.stringify(newValue).slice(0, 3900) : '',
      createdAt: '__SERVER_TIME__',
    },
    req.idToken,
    false
  );
  } catch (err) {
    console.warn("Audit log ignorat:", err.message);
  }
}

// --- Public Visit & Heartbeat Tracking (/api/analytics/visit) ---
app.post('/api/analytics/visit', async (req, res) => {
  try {
    const clientIp = extractClientIp(req);
    if (!checkRateLimit(analyticsRateMap, clientIp, 180, 60_000)) {
      return res.status(429).json({ ok: false });
    }

    const body = req.body || {};
    const rawPath = String(body.path || '/').trim();
    const cleanPath = rawPath.startsWith('/') ? rawPath.split('?')[0].slice(0, 120) : '/';
    const isHeartbeat = Boolean(body.isHeartbeat);
    const screen = String(body.screen || '').slice(0, 32);

    let refHost = 'Direct';
    if (typeof body.referrer === 'string' && body.referrer.trim()) {
      try {
        const refUrl = new URL(body.referrer);
        if (refUrl.hostname && refUrl.hostname !== req.hostname) {
          refHost = refUrl.hostname.slice(0, 80);
        }
      } catch {
        // ignore invalid referrer
      }
    }

    const token = extractToken(req);
    let uid = '';
    let email = '';
    if (token) {
      try {
        const decoded = await verifyFirebaseIdToken(token);
        uid = decoded.uid || '';
        email = decoded.email || '';
        if (uid) metrics.activeUsersMap.set(uid, Date.now());
      } catch {
        // Treat expired/invalid optional token as anonymous visitor
      }
    }

    const guestNameClean =
      typeof body.guestName === 'string' ? body.guestName.trim().slice(0, 50) : '';
    const visitorLabel = email || (guestNameClean ? `Vizitator: ${guestNameClean}` : '');

    const ipHash = crypto.createHash('sha256').update(String(clientIp)).digest('hex').slice(0, 12);
    const visitorKey = String(body.visitorId || ipHash).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || ipHash;
    const rawUa = String(req.headers['user-agent'] || '').slice(0, 240);
    const ua = parseUserAgentInfo(rawUa);
    const now = Date.now();

    if (!analyticsState.visitorSessions || typeof analyticsState.visitorSessions !== 'object') {
      analyticsState.visitorSessions = {};
    }

    const prevSession = analyticsState.visitorSessions[visitorKey];
    const isNewSession = !prevSession || now - Number(prevSession.lastSeenAt || 0) > 30 * 60_000;
    const resolvedUid = uid ? uid : guestNameClean ? '' : prevSession?.uid || '';
    const resolvedEmail = uid
      ? visitorLabel
      : guestNameClean
      ? visitorLabel
      : prevSession?.email || '';
    const resolvedGuestName = uid
      ? ''
      : guestNameClean || prevSession?.guestName || '';
    const session = prevSession
      ? {
          ...prevSession,
          ip: clientIp,
          uid: resolvedUid,
          email: resolvedEmail,
          guestName: resolvedGuestName,
          path: cleanPath,
          device: ua.device,
          browser: ua.browser,
          os: ua.os,
          screen: screen || prevSession.screen || '',
          referrer: refHost !== 'Direct' ? refHost : prevSession.referrer || 'Direct',
          userAgent: rawUa || prevSession.userAgent || '',
          sessionStartedAt: isNewSession ? now : Number(prevSession.sessionStartedAt || prevSession.firstSeenAt || now),
          lastSeenAt: now,
          visitCount: Number(prevSession.visitCount || 0) + (isHeartbeat ? 0 : 1),
          totalWatchSec: Number(prevSession.totalWatchSec || 0),
          watchedChannels: Array.isArray(prevSession.watchedChannels) ? [...prevSession.watchedChannels] : [],
        }
      : {
          visitorKey,
          ip: clientIp,
          uid,
          email: visitorLabel,
          guestName: guestNameClean,
          path: cleanPath,
          device: ua.device,
          browser: ua.browser,
          os: ua.os,
          screen,
          referrer: refHost,
          userAgent: rawUa,
          firstSeenAt: now,
          sessionStartedAt: now,
          lastSeenAt: now,
          visitCount: 1,
          totalWatchSec: 0,
          watching: null,
          watchedChannels: [],
        };

    // Update live playback tracking & watch duration accumulation
    const incomingWatch = body.watching;
    if (incomingWatch && typeof incomingWatch === 'object') {
      const watchTitle = String(incomingWatch.title || '').trim().slice(0, 160);
      const watchType = ['live', 'movie', 'series'].includes(incomingWatch.mediaType)
        ? incomingWatch.mediaType
        : 'live';
      const watchGroup = String(incomingWatch.group || '').trim().slice(0, 80);
      const watchChannelId = String(incomingWatch.channelId || '').trim().slice(0, 100);
      const isPlaying = Boolean(incomingWatch.playing);

      const prevWatch = session.watching;
      if (prevWatch && prevWatch.playing && prevWatch.title) {
        const lastTick = Number(prevWatch.lastHeartbeatAt || prevWatch.startedAt || now);
        const deltaSec = Math.max(0, Math.min(90, Math.round((now - lastTick) / 1000)));
        if (deltaSec > 0) {
          session.totalWatchSec += deltaSec;
          const existingItem = session.watchedChannels.find(
            (w) => w.title === prevWatch.title && w.mediaType === prevWatch.mediaType
          );
          if (existingItem) {
            existingItem.seconds = Number(existingItem.seconds || 0) + deltaSec;
            existingItem.lastWatchedAt = now;
          } else {
            session.watchedChannels.unshift({
              title: prevWatch.title,
              mediaType: prevWatch.mediaType || 'live',
              group: prevWatch.group || '',
              seconds: deltaSec,
              lastWatchedAt: now,
            });
          }
          session.watchedChannels.sort((a, b) => Number(b.lastWatchedAt || 0) - Number(a.lastWatchedAt || 0));
          session.watchedChannels = session.watchedChannels.slice(0, 30);
        }
      }

      if (isPlaying && watchTitle) {
        const sameItem =
          prevWatch &&
          prevWatch.playing &&
          prevWatch.title === watchTitle &&
          prevWatch.mediaType === watchType &&
          now - Number(prevWatch.lastHeartbeatAt || prevWatch.startedAt || 0) < 120_000;
        session.watching = {
          title: watchTitle,
          mediaType: watchType,
          group: watchGroup,
          channelId: watchChannelId,
          playing: true,
          startedAt: sameItem ? Number(prevWatch.startedAt || now) : now,
          lastHeartbeatAt: now,
        };
        // Ensure channel appears immediately in watchedChannels list
        if (!session.watchedChannels.some((w) => w.title === watchTitle && w.mediaType === watchType)) {
          session.watchedChannels.unshift({
            title: watchTitle,
            mediaType: watchType,
            group: watchGroup,
            seconds: 0,
            lastWatchedAt: now,
          });
          session.watchedChannels = session.watchedChannels.slice(0, 30);
        }
      } else {
        session.watching = null;
      }
    } else if (incomingWatch === null) {
      session.watching = null;
    } else if (session.watching?.playing) {
      // Clear stale watching flag if no playback heartbeat for > 90s or navigated away from media pages
      const watchAge = now - Number(session.watching.lastHeartbeatAt || session.watching.startedAt || 0);
      const onMediaRoute =
        cleanPath.startsWith('/live') ||
        cleanPath.startsWith('/movies') ||
        cleanPath.startsWith('/series');
      if (watchAge > 90_000 || !onMediaRoute) {
        session.watching = null;
      }
    }

    analyticsState.visitorSessions[visitorKey] = session;

    activeVisitorsMap.set(visitorKey, {
      ts: now,
      ip: clientIp,
      path: cleanPath,
      uid,
      email: session.email,
      guestName: session.guestName,
      device: ua.device,
      browser: ua.browser,
      os: ua.os,
      screen: session.screen,
      watching: session.watching,
      totalWatchSec: session.totalWatchSec,
      sessionStartedAt: session.sessionStartedAt,
    });

    if (!isHeartbeat) {
      const iso = new Date(now).toISOString();
      const dayKey = iso.slice(0, 10);
      const hourKey = iso.slice(0, 13);

      analyticsState.totalVisits += 1;

      if (!analyticsState.daily[dayKey]) {
        analyticsState.daily[dayKey] = { visits: 0, uniqueVisitors: [] };
      }
      analyticsState.daily[dayKey].visits += 1;
      const dayUniq = analyticsState.daily[dayKey].uniqueVisitors;
      const uniqActor = uid ? `u:${uid}` : `v:${visitorKey}`;
      if (dayUniq.length < 5000 && !dayUniq.includes(uniqActor)) {
        dayUniq.push(uniqActor);
      }

      analyticsState.hourly[hourKey] = (analyticsState.hourly[hourKey] || 0) + 1;

      if (!analyticsState.pages[cleanPath]) {
        analyticsState.pages[cleanPath] = { visits: 0, uniqueVisitors: [] };
      }
      analyticsState.pages[cleanPath].visits += 1;
      const pageUniq = analyticsState.pages[cleanPath].uniqueVisitors;
      if (pageUniq.length < 5000 && !pageUniq.includes(uniqActor)) {
        pageUniq.push(uniqActor);
      }

      analyticsState.devices[ua.device] = (analyticsState.devices[ua.device] || 0) + 1;
      analyticsState.browsers[ua.browser] = (analyticsState.browsers[ua.browser] || 0) + 1;
      analyticsState.oses[ua.os] = (analyticsState.oses[ua.os] || 0) + 1;
      analyticsState.referrers[refHost] = (analyticsState.referrers[refHost] || 0) + 1;

      if (uid) {
        const existingUserStat = analyticsState.userStats[uid] || {
          uid,
          email,
          visits: 0,
          lastSeenAt: 0,
          lastPath: cleanPath,
          device: ua.device,
          browser: ua.browser,
          os: ua.os,
        };
        existingUserStat.email = email || existingUserStat.email;
        existingUserStat.visits += 1;
        existingUserStat.lastSeenAt = now;
        existingUserStat.lastPath = cleanPath;
        existingUserStat.device = ua.device;
        existingUserStat.browser = ua.browser;
        existingUserStat.os = ua.os;
        analyticsState.userStats[uid] = existingUserStat;
      }

      analyticsState.recentVisits.unshift({
        id: `vis_${now}_${crypto.randomBytes(3).toString('hex')}`,
        ts: now,
        ip: clientIp,
        path: cleanPath,
        visitorKey,
        uid,
        email: session.email,
        device: ua.device,
        browser: ua.browser,
        os: ua.os,
        referrer: refHost,
        screen,
        watchingTitle: session.watching?.title || '',
        watchingType: session.watching?.mediaType || '',
      });
      if (analyticsState.recentVisits.length > 200) {
        analyticsState.recentVisits = analyticsState.recentVisits.slice(0, 200);
      }
      scheduleAnalyticsFlush();
    } else {
      if (uid && analyticsState.userStats[uid]) {
        analyticsState.userStats[uid].lastSeenAt = now;
        analyticsState.userStats[uid].lastPath = cleanPath;
      }
      scheduleAnalyticsFlush();
    }

    return res.json({ ok: true, visitorKey });
  } catch (err) {
    console.warn('Analytics visit error:', err?.message || err);
    return res.json({ ok: false });
  }
});


app.get('/api/admin/blocked-ips', requireAuth, requireAdmin, (req, res) => {
  const items = loadBlockedIps();
  blockedIpsCache = items;
  blockedIpsSet = new Set(items.map((x) => x.ip));
  res.json({ ok: true, yourIp: getRealClientIp(req), items });
});

app.post('/api/admin/blocked-ips', requireAuth, requireAdmin, (req, res) => {
  const ip = String(req.body?.ip || '').trim().replace(/^::ffff:/, '');
  const reason = String(req.body?.reason || '').trim().slice(0, 120);
  if (!isValidIpAddress(ip)) {
    return res.status(400).json({ error: 'Adresă IP invalidă.' });
  }
  const myIp = getRealClientIp(req);
  if (ip === '127.0.0.1' || ip === '::1' || (myIp && ip === myIp)) {
    return res.status(400).json({ error: `Nu îți poți bloca propriul IP curent (${ip}).` });
  }
  const items = loadBlockedIps();
  if (items.some((x) => x.ip === ip)) {
    return res.status(400).json({ error: 'Acest IP este deja în lista de blocare.' });
  }
  items.unshift({
    ip,
    reason,
    blockedAt: Date.now(),
    blockedBy: req.user?.email || req.user?.uid || 'admin',
  });
  saveBlockedIps(items);
  res.json({ ok: true, items });
});

app.post('/api/admin/blocked-ips/remove', requireAuth, requireAdmin, (req, res) => {
  const ip = String(req.body?.ip || '').trim();
  const items = loadBlockedIps().filter((x) => x.ip !== ip);
  saveBlockedIps(items);
  res.json({ ok: true, items });
});

app.get('/api/admin/stats', requireAuth, requireAdmin, async (req, res) => {
  try {
    const [users, errors] = await Promise.all([
      fsListCollection('users', req.idToken, 500).catch(() => []),
      fsListCollection('clientErrors', req.idToken, 100).catch(() => []),
    ]);
    const now = Date.now();
    for (const [uid, ts] of metrics.activeUsersMap.entries()) {
      if (now - ts > 15 * 60_000) metrics.activeUsersMap.delete(uid);
    }
    for (const [vk, info] of activeVisitorsMap.entries()) {
      if (now - info.ts > 5 * 60_000) activeVisitorsMap.delete(vk);
    }
    const pendingCount = users.filter((u) => u.status === 'pending').length;
    const approvedCount = users.filter((u) => u.status === 'approved').length;
    const blockedCount = users.filter((u) => u.status === 'blocked').length;
    const dayAgo = now - 86400_000;
    const newAccounts24h = users.filter((u) => {
      const t = u.createdAt ? Date.parse(String(u.createdAt)) : 0;
      return t >= dayAgo;
    }).length;
    const todayKey = new Date(now).toISOString().slice(0, 10);
    const todayBucket = analyticsState.daily[todayKey] || { visits: 0, uniqueVisitors: [] };

    res.json({
      totalUsers: users.length,
      pendingCount,
      approvedCount,
      blockedCount,
      newAccounts24h,
      activeUsersNow: metrics.activeUsersMap.size,
      activeVisitorsNow: activeVisitorsMap.size,
      visitsToday: todayBucket.visits || 0,
      uniqueVisitorsToday: Array.isArray(todayBucket.uniqueVisitors) ? todayBucket.uniqueVisitors.length : 0,
      totalVisits: analyticsState.totalVisits,
      proxyRequestsTotal: metrics.proxyRequestsTotal,
      proxyBlockedTotal: metrics.proxyBlockedTotal,
      proxyErrorsTotal: metrics.proxyErrorsTotal,
      recentErrorsCount: errors.length,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/analytics', requireAuth, requireAdmin, async (req, res) => {
  try {
    const [users, errors] = await Promise.all([
      fsListCollection('users', req.idToken, 500).catch(() => []),
      fsListCollection('clientErrors', req.idToken, 100).catch(() => []),
    ]);
    const now = Date.now();
    for (const [uid, ts] of metrics.activeUsersMap.entries()) {
      if (now - ts > 15 * 60_000) metrics.activeUsersMap.delete(uid);
    }
    for (const [vk, info] of activeVisitorsMap.entries()) {
      if (now - info.ts > 5 * 60_000) activeVisitorsMap.delete(vk);
    }

    const todayKey = new Date(now).toISOString().slice(0, 10);
    const todayBucket = analyticsState.daily[todayKey] || { visits: 0, uniqueVisitors: [] };

    // Helper to extract YYYY-MM-DD from Firestore ISO or timestamp
    const getUserCreatedDay = (u) => {
      if (!u?.createdAt) return '';
      const ms = typeof u.createdAt === 'number' ? u.createdAt : Date.parse(String(u.createdAt));
      if (!Number.isFinite(ms) || ms <= 0) return '';
      return new Date(ms).toISOString().slice(0, 10);
    };
    const registrationsByDay = {};
    for (const u of users) {
      const dk = getUserCreatedDay(u);
      if (dk) registrationsByDay[dk] = (registrationsByDay[dk] || 0) + 1;
    }

    // Last 30 days series (also sliced for last 14 days for backward compatibility)
    const dailySeries30d = [];
    const uniq7dSet = new Set();
    let visits7d = 0;
    for (let i = 29; i >= 0; i--) {
      const d = new Date(now - i * 86400_000);
      const dk = d.toISOString().slice(0, 10);
      const b = analyticsState.daily[dk] || { visits: 0, uniqueVisitors: [] };
      const uList = Array.isArray(b.uniqueVisitors) ? b.uniqueVisitors : [];
      const authUsersCount = uList.filter((entry) => String(entry).startsWith('u:')).length;
      const newRegs = registrationsByDay[dk] || 0;
      if (i < 7) {
        visits7d += b.visits || 0;
        for (const u of uList) uniq7dSet.add(u);
      }
      dailySeries30d.push({
        date: dk,
        label: `${dk.slice(8, 10)}.${dk.slice(5, 7)}`,
        visits: b.visits || 0,
        uniqueVisitors: uList.length,
        authUsers: authUsersCount,
        activeUsers: Math.max(uList.length, authUsersCount),
        newRegistrations: newRegs,
      });
    }
    const dailySeries = dailySeries30d.slice(-14);

    // Last 24 hours series
    const hourlySeries = [];
    let visits24h = 0;
    for (let i = 23; i >= 0; i--) {
      const d = new Date(now - i * 3600_000);
      const hk = d.toISOString().slice(0, 13);
      const v = analyticsState.hourly[hk] || 0;
      visits24h += v;
      hourlySeries.push({
        hourKey: hk,
        label: `${hk.slice(11, 13)}:00`,
        visits: v,
      });
    }

    const toBreakdown = (obj) => {
      const entries = Object.entries(obj || {});
      const sum = entries.reduce((acc, [, val]) => acc + Number(val || 0), 0) || 1;
      return entries
        .map(([name, count]) => ({
          name,
          count: Number(count || 0),
          percent: Math.round((Number(count || 0) / sum) * 100),
        }))
        .sort((a, b) => b.count - a.count);
    };

    const topPages = Object.entries(analyticsState.pages || {})
      .map(([pathName, data]) => ({
        path: pathName,
        visits: Number(data?.visits || 0),
        uniqueVisitors: Array.isArray(data?.uniqueVisitors) ? data.uniqueVisitors.length : 0,
      }))
      .sort((a, b) => b.visits - a.visits)
      .slice(0, 15);

    const dayAgo = now - 86400_000;
    const weekAgo = now - 7 * 86400_000;
    const userBreakdown = {
      total: users.length,
      approved: users.filter((u) => u.status === 'approved').length,
      pending: users.filter((u) => u.status === 'pending').length,
      rejected: users.filter((u) => u.status === 'rejected').length,
      blocked: users.filter((u) => u.status === 'blocked').length,
      verifiedEmail: users.filter((u) => Boolean(u.emailVerified)).length,
      unverifiedEmail: users.filter((u) => !u.emailVerified).length,
      admins: users.filter((u) => u.role === 'admin').length,
      new24h: users.filter((u) => (u.createdAt ? Date.parse(String(u.createdAt)) : 0) >= dayAgo).length,
      new7d: users.filter((u) => (u.createdAt ? Date.parse(String(u.createdAt)) : 0) >= weekAgo).length,
    };

    const topUsers = users
      .map((u) => {
        const stat = analyticsState.userStats[u.uid];
        const liveSeen = metrics.activeUsersMap.get(u.uid) || 0;
        const lastSeenAt = Math.max(Number(stat?.lastSeenAt || 0), liveSeen);
        return {
          uid: u.uid,
          email: u.email || stat?.email || '',
          displayName: u.displayName || '',
          status: u.status || 'pending',
          role: u.role || 'user',
          emailVerified: Boolean(u.emailVerified),
          visits: Number(stat?.visits || 0),
          lastSeenAt,
          lastPath: stat?.lastPath || '',
          device: stat?.device || '',
          browser: stat?.browser || '',
          isOnlineNow: liveSeen > 0 && now - liveSeen < 15 * 60_000,
          createdAt: u.createdAt || null,
        };
      })
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt || b.visits - a.visits)
      .slice(0, 200);

    const activeVisitorsList = Array.from(activeVisitorsMap.entries()).map(([vk, info]) => ({
      visitorKey: vk,
      ...info,
    }));

    const visitorSessions = Object.values(analyticsState.visitorSessions || {})
      .map((s) => {
        const lastSeenAt = Number(s.lastSeenAt || 0);
        const isOnlineNow = now - lastSeenAt < 3 * 60_000;
        const watchFresh =
          Boolean(s.watching?.playing) &&
          now - Number(s.watching?.lastHeartbeatAt || s.watching?.startedAt || 0) < 120_000;
        const currentWatchSec = watchFresh
          ? Math.max(1, Math.round((now - Number(s.watching.startedAt || now)) / 1000))
          : 0;
        const sessionDurationSec = Math.max(
          0,
          Math.round((lastSeenAt - Number(s.sessionStartedAt || s.firstSeenAt || lastSeenAt)) / 1000)
        );
        return {
          visitorKey: s.visitorKey,
          ip: s.ip || 'unknown',
          name: s.email || (s.guestName ? `Vizitator: ${s.guestName}` : ''),
          guestName: s.guestName || '',
          uid: s.uid || '',
          path: s.path || '/',
          device: s.device || 'Necunoscut',
          browser: s.browser || 'Necunoscut',
          os: s.os || 'Necunoscut',
          screen: s.screen || '',
          referrer: s.referrer || 'Direct',
          firstSeenAt: Number(s.firstSeenAt || lastSeenAt),
          sessionStartedAt: Number(s.sessionStartedAt || s.firstSeenAt || lastSeenAt),
          lastSeenAt,
          visitCount: Number(s.visitCount || 1),
          sessionDurationSec,
          totalWatchSec: Number(s.totalWatchSec || 0),
          isOnlineNow,
          watching: watchFresh
            ? {
                title: s.watching.title,
                mediaType: s.watching.mediaType || 'live',
                group: s.watching.group || '',
                startedAt: Number(s.watching.startedAt || now),
                currentWatchSec,
              }
            : null,
          watchedChannels: Array.isArray(s.watchedChannels) ? s.watchedChannels.slice(0, 15) : [],
        };
      })
      .sort((a, b) => {
        if (a.isOnlineNow !== b.isOnlineNow) return a.isOnlineNow ? -1 : 1;
        return b.lastSeenAt - a.lastSeenAt;
      })
      .slice(0, 200);

    // Also merge guest/named visitors into topUsers so "Statistici utilizatori" displays them too
    const existingUids = new Set(topUsers.map((u) => u.uid));
    const guestTopUsers = visitorSessions
      .filter((s) => !s.uid || !existingUids.has(s.uid))
      .map((s) => ({
        uid: `guest_${s.visitorKey}`,
        email: s.name || `Anonim (${s.ip})`,
        displayName: s.ip ? `IP: ${s.ip}` : '',
        status: 'guest',
        role: 'guest',
        emailVerified: false,
        visits: s.visitCount,
        lastSeenAt: s.lastSeenAt,
        lastPath: s.path,
        device: s.device,
        browser: s.browser,
        isOnlineNow: s.isOnlineNow,
        createdAt: s.firstSeenAt,
      }));
    const mergedTopUsers = [...topUsers, ...guestTopUsers]
      .sort((a, b) => {
        if (a.isOnlineNow !== b.isOnlineNow) return a.isOnlineNow ? -1 : 1;
        return b.lastSeenAt - a.lastSeenAt || b.visits - a.visits;
      })
      .slice(0, 250);

    const activeWatchingNow = visitorSessions.filter((v) => v.isOnlineNow && v.watching).length;

    res.json({
      summary: {
        totalVisits: analyticsState.totalVisits,
        visitsToday: todayBucket.visits || 0,
        uniqueVisitorsToday: Array.isArray(todayBucket.uniqueVisitors) ? todayBucket.uniqueVisitors.length : 0,
        visits24h,
        visits7d,
        uniqueVisitors7d: uniq7dSet.size,
        activeVisitorsNow: activeVisitorsMap.size,
        activeWatchingNow,
        activeAuthVisitorsNow: activeVisitorsList.filter((v) => Boolean(v.uid)).length,
        activeAnonVisitorsNow: activeVisitorsList.filter((v) => !v.uid).length,
        activeUsersNow: metrics.activeUsersMap.size,
        proxyRequestsTotal: metrics.proxyRequestsTotal,
        proxyBlockedTotal: metrics.proxyBlockedTotal,
        proxyErrorsTotal: metrics.proxyErrorsTotal,
        recentErrorsCount: errors.length,
      },
      userBreakdown,
      dailySeries,
      dailySeries30d,
      hourlySeries,
      topPages,
      devices: toBreakdown(analyticsState.devices),
      browsers: toBreakdown(analyticsState.browsers),
      oses: toBreakdown(analyticsState.oses),
      referrers: toBreakdown(analyticsState.referrers).slice(0, 10),
      topUsers: mergedTopUsers,
      visitorSessions,
      activeVisitors: activeVisitorsList.slice(0, 50),
      recentVisits: analyticsState.recentVisits.slice(0, 100),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/analytics/reset', requireAuth, requireAdmin, async (req, res) => {
  try {
    analyticsState = createEmptyAnalyticsState();
    activeVisitorsMap.clear();
    flushAnalyticsNow();
    await writeAuditLog(req, 'analytics.reset', 'analytics', '***', 'reset');
    res.json({ ok: true, message: 'Statisticile de vizite au fost resetate.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/users/action', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { action, uids, payload } = req.body || {};
    if (!action || !Array.isArray(uids) || uids.length === 0) {
      return res.status(400).json({ error: 'Acțiune sau listă de utilizatori invalidă.' });
    }

    const results = [];
    for (const targetUid of uids) {
      if (!targetUid || typeof targetUid !== 'string') continue;
      const current = await fsGetDoc(`users/${targetUid}`, req.idToken);
      if (!current) continue;

      if (action === 'delete') {
        if (targetUid === req.user.uid) {
          return res.status(400).json({ error: 'Nu îți poți șterge propriul cont de administrator.' });
        }
        await fsDeleteDoc(`users/${targetUid}`, req.idToken);
        await fsDeleteDoc(`admins/${targetUid}`, req.idToken).catch(() => {});
        if (hasServiceAccount) {
          await admin.auth().deleteUser(targetUid).catch(() => {});
        }
        await writeAuditLog(req, 'user.delete', targetUid, current, null);
        results.push({ uid: targetUid, ok: true });
        continue;
      }

      const patch = { updatedAt: '__SERVER_TIME__' };
      if (action === 'approve' || action === 'activate') {
        patch.status = 'approved';
        const durationDays = Number(payload?.durationDays || 0);
        if (Number.isFinite(durationDays) && durationDays > 0 && durationDays <= 3650) {
          const existingMs = current.expiresAt ? Date.parse(String(current.expiresAt)) : 0;
          const baseMs = Number.isFinite(existingMs) && existingMs > Date.now() ? existingMs : Date.now();
          patch.expiresAt = new Date(baseMs + durationDays * 24 * 60 * 60 * 1000).toISOString();
        } else if (payload?.clearExpiry === true) {
          patch.expiresAt = '';
        }
        if (typeof payload?.note === 'string' && payload.note.trim()) {
          patch.note = payload.note.trim().slice(0, 1000);
        }
      } else if (action === 'reject') {
        patch.status = 'rejected';
      } else if (action === 'block' || action === 'suspend') {
        if (targetUid === req.user.uid) {
          return res.status(400).json({ error: 'Nu îți poți suspenda propriul cont de administrator.' });
        }
        patch.status = 'blocked';
        patch.forceLogoutAt = Date.now();
        if (typeof payload?.note === 'string' && payload.note.trim()) {
          patch.note = payload.note.trim().slice(0, 1000);
        }
      } else if (action === 'unblock' || action === 'reactivate') {
        patch.status = 'approved';
      } else if (action === 'setRole' && ['user', 'moderator', 'admin'].includes(payload?.role)) {
        patch.role = payload.role;
        if (payload.role === 'admin') {
          await fsSetDoc(
            `admins/${targetUid}`,
            {
              uid: targetUid,
              email: current.email || '',
              addedBy: req.user.uid,
              createdAt: '__SERVER_TIME__',
            },
            req.idToken,
            false
          );
        } else if (targetUid !== req.user.uid) {
          await fsDeleteDoc(`admins/${targetUid}`, req.idToken).catch(() => {});
        }
      } else if (action === 'forceLogout') {
        patch.forceLogoutAt = Date.now();
        if (hasServiceAccount) {
          await admin.auth().revokeRefreshTokens(targetUid).catch(() => {});
        }
      } else if (action === 'updateMeta') {
        if (typeof payload?.displayName === 'string') patch.displayName = payload.displayName.slice(0, 120);
        if (typeof payload?.note === 'string') patch.note = payload.note.slice(0, 1000);
        if (typeof payload?.expiresAt === 'string') patch.expiresAt = payload.expiresAt.slice(0, 40);
        if (payload?.maxLists !== undefined) patch.maxLists = Number(payload.maxLists);
        if (payload?.maxProfiles !== undefined) patch.maxProfiles = Number(payload.maxProfiles);
      }

      await fsSetDoc(`users/${targetUid}`, patch, req.idToken, true);
      await writeAuditLog(req, `user.${action}`, targetUid, current, patch);
      results.push({
        uid: targetUid,
        ok: true,
        email: current.email || '',
        displayName: current.displayName || '',
        expiresAt: patch.expiresAt || current.expiresAt || '',
        reason: typeof payload?.note === 'string' ? payload.note.trim().slice(0, 500) : '',
      });
    }

    let emailNote;
    const notifyActions = ['approve', 'activate', 'unblock', 'reactivate', 'block', 'suspend', 'reject'];
    if (notifyActions.includes(action)) {
      if (!runtimeSecrets.smtpHost || !runtimeSecrets.smtpPass) {
        emailNote =
          'Acțiune aplicată. Notificarea email nu a fost trimisă (configurează parola SMTP pentru mail.siltv.eu în Panou Admin → Email și SMTP).';
      } else {
        const { authPublic } = await getServerConfigs(req.idToken);
        const isActivate = action === 'approve' || action === 'activate' || action === 'unblock' || action === 'reactivate';
        const isSuspend = action === 'block' || action === 'suspend';
        const tplKey = isActivate ? 'approved' : 'rejected';
        const fallbackTpl = isActivate
          ? {
              subject: 'Contul tău SilTV a fost activat',
              body: 'Salut {{nume}},\n\nContul tău SilTV ({{email}}) a fost activat cu acces complet. Te poți bucura acum de toate canalele și filmele fără limită de timp.{{expiryLine}}\n\nEchipa SilTV',
            }
          : isSuspend
            ? {
                subject: 'Contul tău SilTV a fost suspendat',
                body: 'Salut {{nume}},\n\nContul tău SilTV ({{email}}) a fost suspendat temporar de administrator.{{reasonLine}}\n\nPentru detalii sau reactivare, te rugăm să ne contactezi prin pagina Contact din aplicație.\n\nEchipa SilTV',
              }
            : {
                subject: 'Status cerere cont SilTV',
                body: 'Salut {{nume}},\n\nCererea pentru contul {{email}} a fost respinsă.\n\nEchipa SilTV',
              };
        const tpl = isSuspend ? fallbackTpl : authPublic?.emailTemplates?.[tplKey] || fallbackTpl;
        let sentCount = 0;
        let failedCount = 0;
        for (const r of results) {
          if (!r.ok || !r.email) continue;
          try {
            const expiryLine = r.expiresAt
              ? `\nValabilitate abonament: până la ${new Date(r.expiresAt).toLocaleDateString('ro-RO')}.`
              : '';
            const reasonLine = r.reason ? `\nMotiv: ${r.reason}` : '';
            const subj = String(tpl.subject || fallbackTpl.subject)
              .replaceAll('{{nume}}', r.displayName || r.email)
              .replaceAll('{{email}}', r.email);
            const bodyTxt = String(tpl.body || fallbackTpl.body)
              .replaceAll('{{nume}}', r.displayName || r.email)
              .replaceAll('{{email}}', r.email)
              .replaceAll('{{expiryLine}}', expiryLine)
              .replaceAll('{{reasonLine}}', reasonLine);
            await sendSmtpEmail({
              to: r.email,
              subject: subj,
              text: bodyTxt,
              html: buildSystemEmailHtml({
                title: subj,
                badgeText: isActivate ? 'Cont Activat · SilTV' : isSuspend ? 'Alertă Cont · SilTV' : 'Notificare SilTV',
                bodyText: bodyTxt,
              }),
            });
            sentCount++;
          } catch {
            failedCount++;
          }
        }
        if (sentCount > 0 || failedCount > 0) {
          emailNote =
            failedCount === 0
              ? `Notificare email trimisă prin mail.siltv.eu (${sentCount}).`
              : `Emailuri trimise: ${sentCount}, eșuate: ${failedCount}. Verifică setările SMTP.`;
        }
      }
    }

    res.json({ ok: true, results, emailNote });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/config/save', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { section, data, summary } = req.body || {};
    if (!section || !data || typeof data !== 'object') {
      return res.status(400).json({ error: 'Secțiune sau date invalide.' });
    }
    const previous = (await fsGetDoc(`config/${section}`, req.idToken)) || {};
    const versionId = `ver_${section}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

    await fsSetDoc(
      `configVersions/${versionId}`,
      {
        id: versionId,
        section,
        changedBy: req.user.uid,
        changedByEmail: req.user.email || '',
        summary: String(summary || `Actualizare ${section}`).slice(0, 240),
        data: previous,
        createdAt: '__SERVER_TIME__',
      },
      req.idToken,
      false
    );

    await fsSetDoc(
      `config/${section}`,
      {
        ...data,
        section,
        updatedBy: req.user.uid,
        updatedAt: '__SERVER_TIME__',
      },
      req.idToken,
      false
    );

    publicCache.invalidateAndRefresh({ bearerToken: req.idToken }).catch(() => {}); // Invalidate server public cache immediately
    await writeAuditLog(req, `config.save.${section}`, `config/${section}`, previous, data);
    res.json({ ok: true, versionId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/config/rollback', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { versionId } = req.body || {};
    if (!versionId) return res.status(400).json({ error: 'ID versiune lipsă.' });
    const ver = await fsGetDoc(`configVersions/${versionId}`, req.idToken);
    if (!ver || !ver.section || !ver.data) {
      return res.status(404).json({ error: 'Versiunea nu a fost găsită.' });
    }
    const current = (await fsGetDoc(`config/${ver.section}`, req.idToken)) || {};
    await fsSetDoc(
      `config/${ver.section}`,
      {
        ...ver.data,
        section: ver.section,
        updatedBy: req.user.uid,
        updatedAt: '__SERVER_TIME__',
      },
      req.idToken,
      false
    );
    publicCache.invalidateAndRefresh({ bearerToken: req.idToken }).catch(() => {});
    await writeAuditLog(req, `config.rollback.${ver.section}`, versionId, current, ver.data);
    res.json({ ok: true, section: ver.section, data: ver.data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/secrets/status', requireAuth, requireAdmin, (_req, res) => {
  res.json({
    hasTurnstileSecret: Boolean(runtimeSecrets.turnstileSecretKey),
    hasStripeSecret: Boolean(process.env.STRIPE_SECRET_KEY),
    smtpHost: runtimeSecrets.smtpHost || 'mail.siltv.eu',
    smtpPort: Number(runtimeSecrets.smtpPort) || 465,
    smtpSecure: Boolean(runtimeSecrets.smtpSecure),
    smtpUser: runtimeSecrets.smtpUser || 'admin@siltv.eu',
    smtpFrom: runtimeSecrets.smtpFrom || 'SilTV <admin@siltv.eu>',
    hasSmtpPass: Boolean(runtimeSecrets.smtpPass),
    smtpConfigured: Boolean(runtimeSecrets.smtpHost && runtimeSecrets.smtpPass),
  });
});

app.post('/api/admin/secrets/update', requireAuth, requireAdmin, async (req, res) => {
  try {
    const {
      turnstileSecretKey,
      clearTurnstileSecret,
      smtpHost,
      smtpPort,
      smtpSecure,
      smtpUser,
      smtpPass,
      smtpFrom,
      clearSmtp,
    } = req.body || {};

    if (clearTurnstileSecret) {
      runtimeSecrets.turnstileSecretKey = '';
    } else if (typeof turnstileSecretKey === 'string' && turnstileSecretKey.trim()) {
      runtimeSecrets.turnstileSecretKey = turnstileSecretKey.trim();
    }

    if (clearSmtp) {
      runtimeSecrets.smtpHost = 'mail.siltv.eu';
      runtimeSecrets.smtpPort = 465;
      runtimeSecrets.smtpSecure = true;
      runtimeSecrets.smtpUser = 'admin@siltv.eu';
      runtimeSecrets.smtpPass = '';
      runtimeSecrets.smtpFrom = 'SilTV <admin@siltv.eu>';
    } else {
      if (typeof smtpHost === 'string') {
        const trimmedHost = smtpHost.trim();
        if (trimmedHost && !isAllowedSmtpHost(trimmedHost)) {
          return res.status(400).json({ error: 'Adresa serverului SMTP (host) nu este validă.' });
        }
        runtimeSecrets.smtpHost = trimmedHost;
      }
      if (smtpPort !== undefined && smtpPort !== '') {
        const parsedPort = Number(smtpPort);
        if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
          return res.status(400).json({ error: 'Portul SMTP trebuie să fie între 1 și 65535.' });
        }
        runtimeSecrets.smtpPort = parsedPort;
      }
      if (typeof smtpSecure === 'boolean') {
        runtimeSecrets.smtpSecure = runtimeSecrets.smtpPort === 465 ? true : smtpSecure;
      } else if (runtimeSecrets.smtpPort === 465) {
        runtimeSecrets.smtpSecure = true;
      }
      if (typeof smtpUser === 'string') runtimeSecrets.smtpUser = sanitizeHeaderValue(smtpUser);
      if (typeof smtpPass === 'string' && smtpPass !== '') runtimeSecrets.smtpPass = smtpPass;
      if (typeof smtpFrom === 'string') runtimeSecrets.smtpFrom = sanitizeHeaderValue(smtpFrom);
    }

    await persistRuntimeSecrets();
    await writeAuditLog(req, 'secrets.update', 'serverSecrets/runtime', '***', '***').catch(e => console.warn('Audit log ignorat:', e.message));

    res.json({
      ok: true,
      message: clearSmtp
        ? 'Parola SMTP a fost ștearsă de pe server.'
        : 'Setările SMTP (mail.siltv.eu:465) și secretele serverului au fost salvate.',
      status: {
        hasTurnstileSecret: Boolean(runtimeSecrets.turnstileSecretKey),
        hasStripeSecret: Boolean(process.env.STRIPE_SECRET_KEY),
        smtpHost: runtimeSecrets.smtpHost || 'mail.siltv.eu',
        smtpPort: Number(runtimeSecrets.smtpPort) || 465,
        smtpSecure: Boolean(runtimeSecrets.smtpSecure),
        smtpUser: runtimeSecrets.smtpUser || 'admin@siltv.eu',
        smtpFrom: runtimeSecrets.smtpFrom || 'SilTV <admin@siltv.eu>',
        hasSmtpPass: Boolean(runtimeSecrets.smtpPass),
        smtpConfigured: Boolean(runtimeSecrets.smtpHost && runtimeSecrets.smtpPass),
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/test-channel', requireAuth, requireAdmin, async (req, res) => {
  const url = String(req.body?.url || '').trim();
  if (!url) return res.status(400).json({ ok: false, error: 'URL lipsă.' });
  try {
    const { limits } = await getServerConfigs(req.idToken);
    const { res: upstream, finalUrl } = await fetchWithSafeRedirects(
      url,
      { method: 'GET', headers: { 'User-Agent': limits.proxyUserAgent || 'SilTV-Player/1.0' } },
      limits
    );
    const ct = upstream.headers.get('content-type') || 'necunoscut';
    if (!upstream.ok) {
      return res.json({
        ok: false,
        status: upstream.status,
        contentType: ct,
        error: `Streamul a returnat HTTP ${upstream.status}.`,
      });
    }
    const reader = upstream.body?.getReader();
    const firstChunk = reader ? await reader.read() : { value: new Uint8Array() };
    reader?.cancel().catch(() => {});
    const sample = new TextDecoder().decode((firstChunk.value || new Uint8Array()).slice(0, 256));
    const isHls = sample.includes('#EXTM3U');
    res.json({
      ok: true,
      status: upstream.status,
      contentType: ct,
      finalUrl: redactUrl(finalUrl),
      detectedType: isHls ? 'HLS (.m3u8)' : ct.includes('video') ? 'Stream video direct' : 'Stream valid',
    });
  } catch (err) {
    res.json({ ok: false, error: err.message || 'Eroare la testarea canalului.' });
  }
});

app.post('/api/admin/admins/manage', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { action, uid, email } = req.body || {};
    const admins = await fsListCollection('admins', req.idToken, 100);
    if (action === 'remove') {
      if (admins.length <= 1) {
        return res.status(400).json({ error: 'Nu poți elimina ultimul administrator.' });
      }
      if (uid === req.user.uid) {
        return res.status(400).json({ error: 'Nu te poți elimina pe tine însuți.' });
      }
      await fsDeleteDoc(`admins/${uid}`, req.idToken);
      await fsSetDoc(`users/${uid}`, { role: 'user', updatedAt: '__SERVER_TIME__' }, req.idToken, true).catch(() => {});
      await writeAuditLog(req, 'admin.remove', uid, { uid }, null);
      return res.json({ ok: true });
    }
    if (action === 'add' && uid) {
      await fsSetDoc(
        `admins/${uid}`,
        { uid, email: email || '', addedBy: req.user.uid, createdAt: '__SERVER_TIME__' },
        req.idToken,
        false
      );
      await fsSetDoc(`users/${uid}`, { role: 'admin', status: 'approved', updatedAt: '__SERVER_TIME__' }, req.idToken, true).catch(() => {});
      await writeAuditLog(req, 'admin.add', uid, null, { uid, email });
      return res.json({ ok: true });
    }
    return res.status(400).json({ error: 'Parametri invalizi.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/test-email', requireAuth, requireAdmin, async (req, res) => {
  const { to, subject, body } = req.body || {};
  const targetEmail = sanitizeHeaderValue(to || req.user.email || '');
  if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
    return res.status(400).json({ ok: false, error: 'Adresa destinatară lipsește sau este invalidă.' });
  }
  if (!runtimeSecrets.smtpHost || !runtimeSecrets.smtpPass) {
    return res.json({
      ok: false,
      simulated: true,
      message:
        'Parola serverului SMTP (mail.siltv.eu:465) nu este salvată încă. Introdu parola contului admin@siltv.eu mai sus și apasă „Salvează setările SMTP”.',
      preview: { to: targetEmail, subject, body },
    });
  }
  try {
    await sendSmtpEmail({
      to: targetEmail,
      subject: String(subject || 'Email de test SilTV'),
      text: String(body || 'Acesta este un email de test trimis prin serverul SMTP mail.siltv.eu (port 465).'),
    });
    await writeAuditLog(req, 'email.test', targetEmail, '', String(subject || 'Test SMTP'));
    return res.json({
      ok: true,
      message: `Emailul de test a fost trimis cu succes către ${targetEmail}.`,
    });
  } catch (err) {
    return res.status(400).json({
      ok: false,
      error: err.message,
      message: `Eroare la trimiterea prin SMTP: ${err.message}`,
    });
  }
});

// --- Password Reset Notification Service (via mail.siltv.eu:465) ---
const passwordResetRateMap = new Map(); // key -> { count, windowStart }
app.post('/api/auth/request-password-reset', async (req, res) => {
  const cleanEmail = sanitizeHeaderValue(req.body?.email || '').toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 200) {
    return res.status(400).json({ ok: false, error: 'Introdu o adresă de email validă.' });
  }

  const clientIp = extractClientIp(req);
  const rateKey = `${clientIp}:${cleanEmail}`;
  const now = Date.now();
  const entry = passwordResetRateMap.get(rateKey);
  if (entry && now - entry.windowStart < 15 * 60 * 1000) {
    if (entry.count >= 5) {
      return res.status(429).json({
        ok: false,
        error: 'Prea multe cereri de resetare. Încearcă din nou peste 15 minute.',
      });
    }
    entry.count += 1;
  } else {
    passwordResetRateMap.set(rateKey, { count: 1, windowStart: now });
  }

  const genericOk = {
    ok: true,
    message:
      'Dacă există un cont SilTV asociat acestei adrese, am trimis notificarea de resetare a parolei pe email.',
  };

  if (!runtimeSecrets.smtpHost || !runtimeSecrets.smtpPass) {
    return res.json({ ...genericOk, smtpDispatched: false });
  }

  try {
    let resetLink = '';
    if (hasServiceAccount) {
      try {
        resetLink = await admin.auth().generatePasswordResetLink(cleanEmail);
      } catch {
        // Do not reveal whether the email exists in Firebase Auth
        return res.json({ ...genericOk, smtpDispatched: false });
      }
    }

    const subject = 'Resetare parolă cont SilTV';
    const bodyText = resetLink
      ? `Salut,\n\nAm primit o solicitare de resetare a parolei pentru contul tău SilTV (${cleanEmail}).\n\nApasă butonul de mai jos sau accesează linkul pentru a seta o parolă nouă:\n${resetLink}\n\nDacă nu ai solicitat resetarea parolei, poți ignora acest mesaj în siguranță.\n\nEchipa SilTV`
      : `Salut,\n\nAm primit o solicitare de resetare a parolei pentru contul tău SilTV (${cleanEmail}).\n\nVerifică emailul cu linkul de resetare primit în inbox (sau folderul Spam) pentru a alege o parolă nouă. Dacă nu tu ai făcut această cerere, te rugăm să contactezi suportul SilTV.\n\nEchipa SilTV`;

    await sendSmtpEmail({
      to: cleanEmail,
      subject,
      text: bodyText,
      html: buildSystemEmailHtml({
        title: subject,
        badgeText: 'Securitate · Resetare Parolă',
        bodyText,
        actionLabel: resetLink ? 'Resetează parola acum' : '',
        actionUrl: resetLink,
      }),
    });
    return res.json({ ...genericOk, smtpDispatched: true });
  } catch (err) {
    console.warn('Eroare trimitere email resetare parolă:', err?.message || err);
    return res.json({ ...genericOk, smtpDispatched: false });
  }
});

// --- Admin System Alerts Broadcast Service (via mail.siltv.eu:465) ---
app.post('/api/admin/alerts/send', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { target = 'all', emails = [], severity = 'info', subject, message } = req.body || {};
    const cleanSubject = sanitizeHeaderValue(subject || '').slice(0, 180);
    const cleanMessage = String(message || '').trim().slice(0, 5000);
    if (!cleanSubject || !cleanMessage) {
      return res.status(400).json({ ok: false, error: 'Completează subiectul și mesajul alertei.' });
    }
    if (!runtimeSecrets.smtpHost || !runtimeSecrets.smtpPass) {
      return res.status(400).json({
        ok: false,
        error:
          'Serverul SMTP mail.siltv.eu:465 nu are parola configurată. Introdu parola în secțiunea SMTP de mai sus și salvează.',
      });
    }

    const recipients = new Set();
    if (target === 'specific') {
      const list = Array.isArray(emails) ? emails : String(emails || '').split(/[\s,;]+/);
      for (const raw of list) {
        const clean = sanitizeHeaderValue(raw).toLowerCase();
        if (clean && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) recipients.add(clean);
      }
    } else {
      const allUsers = await fsListCollection('users', req.idToken, 500);
      for (const u of allUsers) {
        const email = sanitizeHeaderValue(u.email || '').toLowerCase();
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
        const st = String(u.status || 'pending');
        if (target === 'all') recipients.add(email);
        else if (target === 'active' && st === 'approved') recipients.add(email);
        else if (target === 'pending' && st === 'pending') recipients.add(email);
        else if (target === 'suspended' && (st === 'blocked' || st === 'rejected')) recipients.add(email);
      }
    }

    const recipientList = Array.from(recipients).slice(0, 200);
    if (recipientList.length === 0) {
      return res.status(400).json({
        ok: false,
        error: 'Nu există destinatari eligibili pentru filtrul selectat.',
      });
    }

    const badgeBySeverity = {
      info: 'Alertă Sistem · SilTV',
      warning: 'Atenție · SilTV',
      maintenance: 'Mentenanță · SilTV',
      billing: 'Abonament & Plăți · SilTV',
    };
    const badgeText = badgeBySeverity[severity] || badgeBySeverity.info;
    const html = buildSystemEmailHtml({
      title: cleanSubject,
      badgeText,
      bodyText: cleanMessage,
    });

    let sentCount = 0;
    let failedCount = 0;
    for (const email of recipientList) {
      try {
        await sendSmtpEmail({
          to: email,
          subject: cleanSubject,
          text: cleanMessage,
          html,
        });
        sentCount += 1;
      } catch {
        failedCount += 1;
      }
    }

    await writeAuditLog(
      req,
      'alerts.send',
      `${target}:${recipientList.length}`,
      '',
      `${cleanSubject} (sent:${sentCount}, failed:${failedCount})`
    );

    return res.json({
      ok: sentCount > 0,
      sentCount,
      failedCount,
      totalRecipients: recipientList.length,
      message:
        failedCount === 0
          ? `Alerta de sistem a fost trimisă către ${sentCount} utilizator(i) prin mail.siltv.eu.`
          : `Trimise: ${sentCount}, eșuate: ${failedCount} din ${recipientList.length} destinatari.`,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// --- Payment Checkout (Stripe API or Admin Payment Links) ---
app.post('/api/payments/create-checkout', requireAuth, async (req, res) => {
  try {
    const { methodId, planId } = req.body || {};
    const snap = await publicCache.getSnapshot();
    const paymentsDoc = snap?.data?.config?.payments || (await fsGetDoc('config/payments', req.idToken)) || {};
    const methods = Array.isArray(paymentsDoc.methods) ? paymentsDoc.methods : [];
    const plans = Array.isArray(paymentsDoc.plans) ? paymentsDoc.plans : [];

    const method = methods.find((m) => m && m.id === methodId && m.enabled !== false);
    if (!method) {
      return res.status(404).json({ ok: false, error: 'Metoda de plată selectată nu este disponibilă.' });
    }
    const plan = plans.find((p) => p && p.id === planId && p.enabled !== false) || plans.find((p) => p && p.enabled !== false) || null;

    // 1) Optional real Stripe Checkout Session when STRIPE_SECRET_KEY is configured server-side
    const stripeKey = process.env.STRIPE_SECRET_KEY || '';
    if (method.type === 'stripe' && stripeKey && plan && Number(plan.amountCents) >= 50) {
      const originHeader = String(req.headers.origin || '').trim();
      const safeOrigin = isSafeHttpsUrl(originHeader)
        ? originHeader
        : `https://${req.get('host') || 'siltv.eu'}`;
      const currency = String(paymentsDoc.currency || 'eur').toLowerCase().slice(0, 3);
      const params = new URLSearchParams();
      params.set('mode', 'payment');
      params.set('success_url', `${safeOrigin}/plans?payment=success`);
      params.set('cancel_url', `${safeOrigin}/plans?payment=cancel`);
      if (req.user.email) params.set('customer_email', req.user.email);
      params.set('line_items[0][quantity]', '1');
      params.set('line_items[0][price_data][currency]', currency);
      params.set('line_items[0][price_data][unit_amount]', String(Math.round(Number(plan.amountCents))));
      params.set('line_items[0][price_data][product_data][name]', `SilTV — ${String(plan.name || 'Abonament')}`);
      params.set('metadata[uid]', req.user.uid);
      params.set('metadata[planId]', String(plan.id || ''));

      const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stripeKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params.toString(),
      });
      const stripeData = await stripeRes.json();
      if (stripeRes.ok && stripeData?.url && isSafeHttpsUrl(stripeData.url)) {
        return res.json({ ok: true, mode: 'stripe_checkout', checkoutUrl: stripeData.url });
      }
      return res.status(400).json({
        ok: false,
        error: stripeData?.error?.message || 'Nu s-a putut inițializa sesiunea Stripe Checkout.',
      });
    }

    // 2) Direct Admin-configured HTTPS link (Stripe Payment Link / PayPal.me / Custom)
    const candidateUrl =
      (method.type === 'stripe' && plan?.stripeLink) ||
      (method.type === 'paypal' && plan?.paypalLink) ||
      method.paymentUrl ||
      '';

    if (candidateUrl && isSafeHttpsUrl(candidateUrl)) {
      return res.json({ ok: true, mode: 'external_link', checkoutUrl: candidateUrl.trim() });
    }

    // 3) Manual payment details fallback
    return res.json({
      ok: true,
      mode: 'manual',
      accountDetails: String(method.accountDetails || ''),
      message: 'Urmează instrucțiunile de plată afișate și trimite confirmarea către administrator.',
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// --- Notify Admin when a user submits a Payment Confirmation ---
const paymentNotifyRateMap = new Map();
app.post('/api/payments/notify-admin', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const now = Date.now();
    const entry = paymentNotifyRateMap.get(uid);
    if (entry && now - entry.windowStart < 15 * 60 * 1000) {
      if (entry.count >= 10) {
        return res.status(429).json({ ok: false, error: 'Prea multe notificări trimise recent.' });
      }
      entry.count += 1;
    } else {
      paymentNotifyRateMap.set(uid, { count: 1, windowStart: now });
    }

    const { methodName = '', planName = '', amountLabel = '', reference = '' } = req.body || {};
    if (!runtimeSecrets.smtpHost || !runtimeSecrets.smtpPass) {
      return res.json({ ok: true, emailSent: false });
    }

    const targets = new Set();
    if (ADMIN_EMAIL && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ADMIN_EMAIL)) {
      targets.add(ADMIN_EMAIL);
    }
    if (runtimeSecrets.smtpUser && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(runtimeSecrets.smtpUser)) {
      targets.add(runtimeSecrets.smtpUser.toLowerCase());
    }

    const userEmail = req.user.email || uid;
    const subject = `Cerere nouă de plată SilTV — ${userEmail}`;
    const bodyText = `Un utilizator a trimis o confirmare de plată în SilTV:\n\nUtilizator: ${userEmail}\nUID: ${uid}\nMetodă de plată: ${String(methodName).slice(0, 80)}\nPlan ales: ${String(planName || 'Standard').slice(0, 80)}\nSumă: ${String(amountLabel || '-').slice(0, 40)}\nReferință / Detalii: ${String(reference || 'Fără referință').slice(0, 240)}\n\nAccesează Panoul Admin → 10. Plăți și abonamente pentru a activa manual contul utilizatorului.`;

    let sent = 0;
    for (const targetEmail of targets) {
      try {
        await sendSmtpEmail({
          to: targetEmail,
          subject,
          text: bodyText,
          html: buildSystemEmailHtml({
            title: subject,
            badgeText: 'Plată Nouă · SilTV',
            bodyText,
          }),
        });
        sent += 1;
      } catch {
        // Non-blocking
      }
    }

    return res.json({ ok: true, emailSent: sent > 0 });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// --- SEO, AI Indexing & SSR Meta Routes (modularized in server/seo.js) ---
const seoManager = createSeoManager({
  rootDir: __dirname,
  firebaseProjectId: FIREBASE_PROJECT_ID,
  hasServiceAccount,
  adminDb,
  firestoreRestBase,
  fromFirestoreDoc,
  fsGetDoc,
  publicCache,
});
seoManager.registerSeoRoutes(app);

// --- Public Bootstrap Cache Endpoints (0 Firestore reads per visitor) ---
const ALLOWED_BOOTSTRAP_SECTIONS = new Set(['all', 'config', 'reviews', 'addons', 'notifications']);

app.get('/api/public/bootstrap', async (req, res) => {
  try {
    const clientIp = extractClientIp(req);
    if (!checkRateLimit(analyticsRateMap, `pub_boot:${clientIp}`, 180, 60_000)) {
      return res.status(429).json({ ok: false, error: 'Prea multe cereri. Încearcă din nou într-un minut.' });
    }
    const rawSection = String(req.query.section || 'all').trim().toLowerCase();
    const section = ALLOWED_BOOTSTRAP_SECTIONS.has(rawSection) ? rawSection : 'all';
    const snap = await publicCache.getSnapshot();
    const etag = `W/"${snap.version}-${section}"`;
    if (req.headers['if-none-match'] === etag) {
      return res.status(304).end();
    }
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=120');
    return res.status(200).json({
      ok: true,
      version: snap.version,
      fetchedAt: snap.fetchedAt,
      hydrated: Boolean(snap.hydrated),
      degraded: Boolean(snap.degraded),
      source: snap.source || 'memory',
      data: publicCache.getSectionPayload(snap, section),
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err?.message || 'Eroare la încărcarea datelor publice.' });
  }
});

app.post('/api/public/reviews/refresh', requireAuth, async (req, res) => {
  try {
    const uid = req.user?.uid || extractClientIp(req);
    if (!checkRateLimit(analyticsRateMap, `rev_ref:${uid}`, 20, 60_000)) {
      return res.status(429).json({ ok: false, error: 'Prea multe actualizări de recenzii.' });
    }
    const result = await publicCache.refreshReviewsOnly({ bearerToken: req.idToken });
    return res.status(200).json({
      ok: true,
      refreshed: Boolean(result.refreshed),
      mediaReviews: result.mediaReviews || [],
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err?.message || 'Eroare la actualizarea recenziilor.' });
  }
});

app.post('/api/admin/cache/refresh', requireAuth, requireAdmin, async (req, res) => {
  try {
    const result = await publicCache.refreshNow({ force: true, bearerToken: req.idToken });
    const d = result.snapshot?.data || {};
    return res.status(200).json({
      ok: Boolean(result.refreshed),
      version: result.snapshot?.version || '0',
      fetchedAt: result.snapshot?.fetchedAt || 0,
      hydrated: Boolean(result.snapshot?.hydrated),
      counts: {
        config: d.config ? Object.keys(d.config).length : 0,
        pages: Array.isArray(d.configPages) ? d.configPages.length : 0,
        channels: Array.isArray(d.defaultChannels) ? d.defaultChannels.length : 0,
        categories: Array.isArray(d.defaultCategories) ? d.defaultCategories.length : 0,
        epgSources: Array.isArray(d.defaultEpgSources) ? d.defaultEpgSources.length : 0,
        movies: Array.isArray(d.defaultMovies) ? d.defaultMovies.length : 0,
        series: Array.isArray(d.defaultSeries) ? d.defaultSeries.length : 0,
        addons: Array.isArray(d.tvAddons) ? d.tvAddons.length : 0,
        reviews: Array.isArray(d.mediaReviews) ? d.mediaReviews.length : 0,
        notifications: Array.isArray(d.pushNotifications) ? d.pushNotifications.length : 0,
      },
      ...(result.error ? { error: String(result.error?.message || result.error) } : {}),
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err?.message || 'Eroare la reîmprospătarea cache-ului.' });
  }
});

// --- Addon TV File Storage & Download Statistics (.wgt, .apk, .zip, .json, etc.) ---
const ADDON_DATA_DIR = path.resolve(__dirname, 'data');
const ADDON_UPLOAD_DIR = path.resolve(ADDON_DATA_DIR, 'addon-files');
const ADDON_STATS_FILE = path.resolve(ADDON_DATA_DIR, 'addon-downloads.json');
const ALLOWED_ADDON_EXTENSIONS = new Set([
  '.wgt',
  '.apk',
  '.xapk',
  '.zip',
  '.json',
  '.ipk',
  '.m3u',
  '.m3u8',
]);
const SAFE_ADDON_FILENAME_REGEX =
  /^addon_[0-9]+_[a-f0-9]{12}\.(wgt|apk|xapk|zip|json|ipk|m3u|m3u8)$/;
const SAFE_ADDON_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_ADDON_TYPES = new Set(['wgt', 'apk', 'addon', 'other']);
const ADDON_MAX_BYTES = 120 * 1024 * 1024; // 120 MB

const addonDownloadState = {
  totalDownloads: 0,
  byAddon: {}, // addonId -> { addonId, name, type, version, fileName, totalDownloads, lastDownloadedAt, daily: { YYYY-MM-DD: number } }
  byFileName: {}, // safeFileName -> addonId
  dailyTotals: {}, // YYYY-MM-DD -> { total, wgt, apk, addon, other }
};
const addonDownloadDedupMap = new Map(); // `${ip}|${addonId}` -> timestampMs
const addonDownloadRateMap = new Map(); // ip -> { count, resetAt }
let addonStatsWriteTimer = null;

function ensureAddonUploadDir() {
  if (!fs.existsSync(ADDON_UPLOAD_DIR)) {
    fs.mkdirSync(ADDON_UPLOAD_DIR, { recursive: true });
  }
}

function loadAddonDownloadStats() {
  try {
    ensureAddonUploadDir();
    if (!fs.existsSync(ADDON_STATS_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(ADDON_STATS_FILE, 'utf8'));
    if (raw && typeof raw === 'object') {
      addonDownloadState.totalDownloads = Number(raw.totalDownloads) || 0;
      addonDownloadState.byAddon =
        raw.byAddon && typeof raw.byAddon === 'object' ? raw.byAddon : {};
      addonDownloadState.byFileName =
        raw.byFileName && typeof raw.byFileName === 'object' ? raw.byFileName : {};
      addonDownloadState.dailyTotals =
        raw.dailyTotals && typeof raw.dailyTotals === 'object' ? raw.dailyTotals : {};
    }
  } catch (err) {
    console.warn('Nu s-au putut încărca statisticile Addon TV:', err?.message || err);
  }
}

function scheduleSaveAddonDownloadStats() {
  if (addonStatsWriteTimer) return;
  addonStatsWriteTimer = setTimeout(() => {
    addonStatsWriteTimer = null;
    try {
      ensureAddonUploadDir();
      fs.writeFileSync(ADDON_STATS_FILE, JSON.stringify(addonDownloadState, null, 2), 'utf8');
    } catch (err) {
      console.warn('Nu s-au putut salva statisticile Addon TV:', err?.message || err);
    }
  }, 400);
}

function checkAddonDownloadRateLimit(clientIp) {
  const now = Date.now();
  const key = clientIp || 'unknown';
  const entry = addonDownloadRateMap.get(key);
  if (!entry || now > entry.resetAt) {
    addonDownloadRateMap.set(key, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 60) return false;
  entry.count += 1;
  return true;
}

const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
function isSafeAddonId(val) {
  return typeof val === 'string' && SAFE_ADDON_ID_REGEX.test(val) && !FORBIDDEN_OBJECT_KEYS.has(val);
}

function recordAddonDownload({ addonId, fileName, name, type, version, clientIp }) {
  const now = Date.now();
  const trimmedId = typeof addonId === 'string' ? addonId.trim() : '';
  const safeId = isSafeAddonId(trimmedId)
    ? trimmedId
    : fileName && addonDownloadState.byFileName[fileName]
      ? addonDownloadState.byFileName[fileName]
      : fileName
        ? `file_${fileName.replace(/[^a-zA-Z0-9_-]/g, '_')}`
        : null;

  if (!safeId || FORBIDDEN_OBJECT_KEYS.has(safeId)) return null;

  const normalizedType = VALID_ADDON_TYPES.has(String(type || '').toLowerCase())
    ? String(type).toLowerCase()
    : fileName && fileName.endsWith('.wgt')
      ? 'wgt'
      : fileName && (fileName.endsWith('.apk') || fileName.endsWith('.xapk'))
        ? 'apk'
        : 'addon';

  // Prune old dedup entries occasionally
  if (addonDownloadDedupMap.size > 2000) {
    for (const [k, ts] of addonDownloadDedupMap.entries()) {
      if (now - ts > 60_000) addonDownloadDedupMap.delete(k);
    }
  }

  const dedupKey = `${clientIp || 'unknown'}|${safeId}`;
  const lastHit = addonDownloadDedupMap.get(dedupKey) || 0;
  const isDuplicateWithinWindow = now - lastHit < 30_000;

  let record = addonDownloadState.byAddon[safeId];
  if (!record) {
    record = {
      addonId: safeId,
      name: String(name || safeId).slice(0, 160),
      type: normalizedType,
      version: String(version || '').slice(0, 40),
      fileName: typeof fileName === 'string' ? fileName.slice(0, 200) : '',
      totalDownloads: 0,
      lastDownloadedAt: null,
      daily: {},
    };
    addonDownloadState.byAddon[safeId] = record;
  } else {
    if (name && typeof name === 'string') record.name = name.trim().slice(0, 160);
    if (VALID_ADDON_TYPES.has(String(type || '').toLowerCase())) record.type = normalizedType;
    if (version && typeof version === 'string') record.version = version.trim().slice(0, 40);
    if (fileName && typeof fileName === 'string') record.fileName = fileName.slice(0, 200);
  }

  if (fileName && SAFE_ADDON_FILENAME_REGEX.test(fileName)) {
    addonDownloadState.byFileName[fileName] = safeId;
  }

  if (!isDuplicateWithinWindow) {
    addonDownloadDedupMap.set(dedupKey, now);
    const dayKey = new Date(now).toISOString().slice(0, 10);

    record.totalDownloads = (Number(record.totalDownloads) || 0) + 1;
    record.lastDownloadedAt = now;
    if (!record.daily || typeof record.daily !== 'object') record.daily = {};
    record.daily[dayKey] = (Number(record.daily[dayKey]) || 0) + 1;

    addonDownloadState.totalDownloads = (Number(addonDownloadState.totalDownloads) || 0) + 1;
    if (!addonDownloadState.dailyTotals[dayKey]) {
      addonDownloadState.dailyTotals[dayKey] = { total: 0, wgt: 0, apk: 0, addon: 0, other: 0 };
    }
    addonDownloadState.dailyTotals[dayKey].total += 1;
    addonDownloadState.dailyTotals[dayKey][record.type] =
      (Number(addonDownloadState.dailyTotals[dayKey][record.type]) || 0) + 1;

    scheduleSaveAddonDownloadStats();

    // Best-effort sync to Firestore tvAddons document when server Admin SDK has service account
    if (adminDb && hasServiceAccount && SAFE_ADDON_ID_REGEX.test(safeId) && !safeId.startsWith('file_')) {
      adminDb
        .collection('tvAddons')
        .doc(safeId)
        .update({
          downloadCount: admin.firestore.FieldValue.increment(1),
          lastDownloadedAt: now,
        })
        .catch(() => {
          // Non-blocking mirror
        });
    }
  }

  return {
    addonId: safeId,
    downloads: record.totalDownloads,
    lastDownloadedAt: record.lastDownloadedAt,
    counted: !isDuplicateWithinWindow,
  };
}

function buildAdminAddonStatsPayload() {
  const now = Date.now();
  const todayKey = new Date(now).toISOString().slice(0, 10);
  const byType = { wgt: 0, apk: 0, addon: 0, other: 0 };
  const allRecords = Object.values(addonDownloadState.byAddon || {});

  for (const r of allRecords) {
    const t = VALID_ADDON_TYPES.has(r.type) ? r.type : 'other';
    byType[t] += Number(r.totalDownloads) || 0;
  }

  const dailySeries14d = [];
  let downloads7d = 0;
  let downloads30d = 0;

  for (let i = 29; i >= 0; i--) {
    const d = new Date(now - i * 24 * 60 * 60 * 1000);
    const key = d.toISOString().slice(0, 10);
    const bucket = addonDownloadState.dailyTotals[key] || {
      total: 0,
      wgt: 0,
      apk: 0,
      addon: 0,
      other: 0,
    };
    downloads30d += Number(bucket.total) || 0;
    if (i < 7) downloads7d += Number(bucket.total) || 0;
    if (i < 14) {
      dailySeries14d.push({
        date: key,
        label: key.slice(5).split('-').reverse().join('.'),
        total: Number(bucket.total) || 0,
        wgt: Number(bucket.wgt) || 0,
        apk: Number(bucket.apk) || 0,
        addon: (Number(bucket.addon) || 0) + (Number(bucket.other) || 0),
      });
    }
  }

  const topAddons = [...allRecords]
    .sort((a, b) => (Number(b.totalDownloads) || 0) - (Number(a.totalDownloads) || 0))
    .slice(0, 20)
    .map((r) => ({
      addonId: r.addonId,
      name: r.name,
      type: r.type,
      version: r.version || '',
      totalDownloads: Number(r.totalDownloads) || 0,
      lastDownloadedAt: r.lastDownloadedAt || null,
    }));

  const byAddon = {};
  for (const r of allRecords) {
    byAddon[r.addonId] = {
      downloads: Number(r.totalDownloads) || 0,
      lastDownloadedAt: r.lastDownloadedAt || null,
    };
  }

  return {
    ok: true,
    totalDownloads: Number(addonDownloadState.totalDownloads) || 0,
    downloadsToday: Number(addonDownloadState.dailyTotals[todayKey]?.total) || 0,
    downloads7d,
    downloads30d,
    byType,
    dailySeries14d,
    topAddons,
    byAddon,
  };
}

function resolveConfinedAddonPath(fileName) {
  if (typeof fileName !== 'string' || !SAFE_ADDON_FILENAME_REGEX.test(fileName)) {
    return null;
  }
  const resolved = path.resolve(ADDON_UPLOAD_DIR, fileName);
  if (!resolved.startsWith(ADDON_UPLOAD_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

app.post(
  '/api/admin/addons/upload',
  requireAuth,
  requireAdmin,
  express.raw({
    type: '*/*',
    limit: ADDON_MAX_BYTES,
  }),
  async (req, res) => {
    try {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ ok: false, error: 'Fișierul încărcat este gol.' });
      }
      if (req.body.length > ADDON_MAX_BYTES) {
        return res
          .status(413)
          .json({ ok: false, error: 'Fișierul depășește limita maximă de 120 MB.' });
      }

      const rawHeaderName = String(req.headers['x-file-name'] || req.query.fileName || '').trim();
      let decodedName = rawHeaderName;
      try {
        decodedName = decodeURIComponent(rawHeaderName);
      } catch {
        // Keep raw header if not URI-encoded
      }
      const cleanOriginal = path.basename(decodedName || 'package.zip').replace(/[\r\n"]/g, '');
      const ext = path.extname(cleanOriginal).toLowerCase();

      if (!ALLOWED_ADDON_EXTENSIONS.has(ext)) {
        return res.status(400).json({
          ok: false,
          error:
            'Extensie neacceptată. Sunt permise doar: .wgt, .apk, .xapk, .zip, .json, .ipk, .m3u, .m3u8.',
        });
      }

      ensureAddonUploadDir();
      const safeFileName = `addon_${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`;
      const targetPath = resolveConfinedAddonPath(safeFileName);
      if (!targetPath) {
        return res.status(400).json({ ok: false, error: 'Nume fișier invalid.' });
      }

      const sha256 = crypto.createHash('sha256').update(req.body).digest('hex');
      await fs.promises.writeFile(targetPath, req.body);

      return res.json({
        ok: true,
        fileName: safeFileName,
        originalFileName: cleanOriginal.slice(0, 255),
        fileSize: req.body.length,
        fileExt: ext.slice(1),
        sha256,
        downloadUrl: `/api/addons/file/${safeFileName}`,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Eroare la salvarea fișierului pe server.',
      });
    }
  }
);

app.post('/api/addons/track-download', (req, res) => {
  const clientIp = String(req.ip || req.headers['x-forwarded-for'] || 'unknown')
    .split(',')[0]
    .trim();
  if (!checkAddonDownloadRateLimit(clientIp)) {
    return res.status(429).json({ ok: false, error: 'Prea multe cereri. Încearcă din nou curând.' });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const addonId = typeof body.addonId === 'string' ? body.addonId.trim() : '';
  if (!isSafeAddonId(addonId)) {
    return res.status(400).json({ ok: false, error: 'ID addon invalid.' });
  }

  const result = recordAddonDownload({
    addonId,
    fileName: typeof body.fileName === 'string' ? body.fileName.trim() : '',
    name: typeof body.name === 'string' ? body.name.trim() : '',
    type: typeof body.type === 'string' ? body.type.trim() : '',
    version: typeof body.version === 'string' ? body.version.trim() : '',
    clientIp,
  });

  if (!result) {
    return res.status(400).json({ ok: false, error: 'Nu s-a putut înregistra descărcarea.' });
  }

  return res.json({ ok: true, ...result });
});

app.get('/api/addons/stats', (_req, res) => {
  const totalsByAddon = {};
  for (const [id, rec] of Object.entries(addonDownloadState.byAddon || {})) {
    totalsByAddon[id] = {
      downloads: Number(rec.totalDownloads) || 0,
      lastDownloadedAt: rec.lastDownloadedAt || null,
    };
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.json({
    ok: true,
    totalDownloads: Number(addonDownloadState.totalDownloads) || 0,
    totalsByAddon,
  });
});

app.get('/api/admin/addons/stats', requireAuth, requireAdmin, (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  return res.json(buildAdminAddonStatsPayload());
});

app.post('/api/admin/addons/stats/reset', requireAuth, requireAdmin, (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const targetId = typeof body.addonId === 'string' ? body.addonId.trim() : '';

  if (targetId) {
    if (!isSafeAddonId(targetId)) {
      return res.status(400).json({ ok: false, error: 'ID addon invalid.' });
    }
    const existing = addonDownloadState.byAddon[targetId];
    if (existing) {
      addonDownloadState.totalDownloads = Math.max(
        0,
        (Number(addonDownloadState.totalDownloads) || 0) - (Number(existing.totalDownloads) || 0)
      );
      if (existing.daily && typeof existing.daily === 'object') {
        for (const [day, count] of Object.entries(existing.daily)) {
          const bucket = addonDownloadState.dailyTotals[day];
          if (bucket) {
            const c = Number(count) || 0;
            bucket.total = Math.max(0, (Number(bucket.total) || 0) - c);
            const t = VALID_ADDON_TYPES.has(existing.type) ? existing.type : 'other';
            bucket[t] = Math.max(0, (Number(bucket[t]) || 0) - c);
          }
        }
      }
      delete addonDownloadState.byAddon[targetId];
      scheduleSaveAddonDownloadStats();
    }
    return res.json(buildAdminAddonStatsPayload());
  }

  addonDownloadState.totalDownloads = 0;
  addonDownloadState.byAddon = {};
  addonDownloadState.dailyTotals = {};
  scheduleSaveAddonDownloadStats();
  return res.json(buildAdminAddonStatsPayload());
});

app.get('/api/addons/file/:fileName', (req, res) => {
  const fileName = String(req.params.fileName || '');
  const targetPath = resolveConfinedAddonPath(fileName);
  if (!targetPath || !fs.existsSync(targetPath)) {
    return res.status(404).json({ ok: false, error: 'Fișierul solicitat nu a fost găsit.' });
  }

  const clientIp = String(req.ip || req.headers['x-forwarded-for'] || 'unknown')
    .split(',')[0]
    .trim();
  const queryAddonId = typeof req.query.addonId === 'string' ? req.query.addonId.trim() : '';
  if (checkAddonDownloadRateLimit(clientIp)) {
    recordAddonDownload({
      addonId: isSafeAddonId(queryAddonId) ? queryAddonId : undefined,
      fileName,
      clientIp,
    });
  }

  const requestedDownloadName = String(req.query.name || fileName)
    .replace(/[^\w.\-\s()]/g, '_')
    .trim()
    .slice(0, 180) || fileName;

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.setHeader('Content-Disposition', `attachment; filename="${requestedDownloadName}"`);
  res.setHeader('Content-Type', 'application/octet-stream');
  return res.sendFile(targetPath);
});

app.delete('/api/admin/addons/file/:fileName', requireAuth, requireAdmin, async (req, res) => {
  try {
    const fileName = String(req.params.fileName || '');
    const targetPath = resolveConfinedAddonPath(fileName);
    if (!targetPath) {
      return res.status(400).json({ ok: false, error: 'Nume fișier invalid.' });
    }
    if (fs.existsSync(targetPath)) {
      await fs.promises.unlink(targetPath);
    }
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err?.message || 'Nu s-a putut șterge fișierul.' });
  }
});

// --- Web Push Notifications (VAPID + Subscription Store) ---
const VAPID_KEYS_FILE = path.resolve(ADDON_DATA_DIR, 'vapid-keys.json');
const PUSH_SUBS_FILE = path.resolve(ADDON_DATA_DIR, 'push-subscriptions.json');
let vapidKeys = null;
const pushSubscriptionsMap = new Map(); // endpoint -> { endpoint, keys: { p256dh, auth }, uid, createdAt, updatedAt }

function ensureDataDir() {
  if (!fs.existsSync(ADDON_DATA_DIR)) {
    fs.mkdirSync(ADDON_DATA_DIR, { recursive: true });
  }
}

function loadPushState() {
  try {
    ensureDataDir();
    if (fs.existsSync(VAPID_KEYS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(VAPID_KEYS_FILE, 'utf8'));
      if (parsed?.publicKey && parsed?.privateKey) {
        vapidKeys = { publicKey: String(parsed.publicKey), privateKey: String(parsed.privateKey) };
      }
    }
    if (!vapidKeys) {
      vapidKeys = webpush.generateVAPIDKeys();
      fs.writeFileSync(VAPID_KEYS_FILE, JSON.stringify(vapidKeys, null, 2), 'utf8');
    }
    webpush.setVapidDetails('mailto:admin@siltv.eu', vapidKeys.publicKey, vapidKeys.privateKey);
  } catch (err) {
    console.warn('Nu s-au putut inițializa cheile VAPID Web Push:', err?.message || err);
  }

  try {
    if (fs.existsSync(PUSH_SUBS_FILE)) {
      const list = JSON.parse(fs.readFileSync(PUSH_SUBS_FILE, 'utf8'));
      if (Array.isArray(list)) {
        for (const sub of list) {
          if (sub && typeof sub.endpoint === 'string' && sub.endpoint.startsWith('https://') && sub.keys?.p256dh && sub.keys?.auth) {
            pushSubscriptionsMap.set(sub.endpoint, sub);
          }
        }
      }
    }
  } catch (err) {
    console.warn('Nu s-au putut încărca abonamentele Web Push:', err?.message || err);
  }
}

function savePushSubscriptions() {
  try {
    ensureDataDir();
    const arr = Array.from(pushSubscriptionsMap.values());
    fs.writeFileSync(PUSH_SUBS_FILE, JSON.stringify(arr, null, 2), 'utf8');
  } catch (err) {
    console.warn('Nu s-au putut salva abonamentele Web Push:', err?.message || err);
  }
}

function isValidPushSubscription(sub) {
  if (!sub || typeof sub !== 'object') return false;
  if (typeof sub.endpoint !== 'string' || !sub.endpoint.startsWith('https://') || sub.endpoint.length > 2000) {
    return false;
  }
  if (!sub.keys || typeof sub.keys !== 'object') return false;
  if (typeof sub.keys.p256dh !== 'string' || sub.keys.p256dh.length < 16 || sub.keys.p256dh.length > 512) {
    return false;
  }
  if (typeof sub.keys.auth !== 'string' || sub.keys.auth.length < 8 || sub.keys.auth.length > 256) {
    return false;
  }
  return true;
}

app.get('/api/push/vapid-public-key', (_req, res) => {
  if (!vapidKeys?.publicKey) {
    return res.status(503).json({ ok: false, error: 'Serviciul Web Push nu este configurat.' });
  }
  return res.json({ ok: true, publicKey: vapidKeys.publicKey });
});

app.post('/api/push/subscribe', async (req, res) => {
  try {
    const clientIp = extractClientIp(req);
    if (!checkRateLimit(analyticsRateMap, `push_sub:${clientIp}`, 30, 60_000)) {
      return res.status(429).json({ ok: false, error: 'Prea multe cereri de abonare push.' });
    }
    const subscription = req.body?.subscription;
    if (!isValidPushSubscription(subscription)) {
      return res.status(400).json({ ok: false, error: 'Abonament Web Push invalid.' });
    }
    if (!pushSubscriptionsMap.has(subscription.endpoint) && pushSubscriptionsMap.size >= 5000) {
      return res.status(503).json({ ok: false, error: 'Limita maximă de abonamente push a fost atinsă.' });
    }
    let uid = null;
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      try {
        const decoded = await verifyFirebaseIdToken(authHeader.slice(7).trim());
        uid = decoded?.uid || null;
      } catch {
        // Anonymous browser push subscription is still permitted
      }
    }
    const existing = pushSubscriptionsMap.get(subscription.endpoint);
    const now = Date.now();
    pushSubscriptionsMap.set(subscription.endpoint, {
      endpoint: subscription.endpoint,
      keys: {
        p256dh: subscription.keys.p256dh,
        auth: subscription.keys.auth,
      },
      uid: uid || existing?.uid || null,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    });
    savePushSubscriptions();
    return res.json({ ok: true, totalSubscriptions: pushSubscriptionsMap.size });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err?.message || 'Nu s-a putut salva abonamentul push.' });
  }
});

app.post('/api/push/unsubscribe', (req, res) => {
  const clientIp = extractClientIp(req);
  if (!checkRateLimit(analyticsRateMap, `push_unsub:${clientIp}`, 30, 60_000)) {
    return res.status(429).json({ ok: false, error: 'Prea multe cereri.' });
  }
  const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
  if (endpoint && pushSubscriptionsMap.has(endpoint)) {
    pushSubscriptionsMap.delete(endpoint);
    savePushSubscriptions();
  }
  return res.json({ ok: true });
});

app.get('/api/admin/push/stats', requireAuth, requireAdmin, (_req, res) => {
  return res.json({
    ok: true,
    totalSubscriptions: pushSubscriptionsMap.size,
    vapidConfigured: Boolean(vapidKeys?.publicKey && vapidKeys?.privateKey),
    publicKeyPreview: vapidKeys?.publicKey ? vapidKeys.publicKey.slice(0, 18) : '',
  });
});

app.post('/api/admin/push/send', requireAuth, requireAdmin, async (req, res) => {
  try {
    if (!vapidKeys?.publicKey) {
      return res.status(503).json({ ok: false, error: 'Cheile VAPID nu sunt inițializate.' });
    }
    const title = String(req.body?.title || '').trim().slice(0, 140);
    const body = String(req.body?.body || '').trim().slice(0, 600);
    const rawUrl = String(req.body?.url || '/').trim();
    const safeUrl = rawUrl.startsWith('/') && !rawUrl.startsWith('//') ? rawUrl.slice(0, 500) : '/';
    const tag = String(req.body?.id || `siltv_${Date.now()}`).slice(0, 64);

    if (!title || !body) {
      return res.status(400).json({ ok: false, error: 'Titlul și mesajul sunt obligatorii.' });
    }

    const payload = JSON.stringify({
      title,
      body,
      url: safeUrl,
      tag,
      icon: '/pwa-192x192.png',
    });

    const subs = Array.from(pushSubscriptionsMap.values());
    let sent = 0;
    let failed = 0;
    let removed = 0;

    await Promise.all(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: sub.keys },
            payload,
            { TTL: 3600 }
          );
          sent += 1;
        } catch (err) {
          failed += 1;
          const status = err?.statusCode;
          if (status === 404 || status === 410) {
            pushSubscriptionsMap.delete(sub.endpoint);
            removed += 1;
          }
        }
      })
    );

    if (removed > 0) {
      savePushSubscriptions();
    }

    publicCache.invalidateAndRefresh({ bearerToken: req.idToken }).catch(() => {});

    return res.json({
      ok: true,
      total: subs.length,
      sent,
      failed,
      removed,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err?.message || 'Eroare la trimiterea Web Push.' });
  }
});

// --- Frontend Serving (Vite Dev Middleware or Static dist/) ---
async function startServer() {
  loadAnalyticsState();
  loadAddonDownloadStats();
  loadPushState();

  // Start loading runtime secrets without blocking HTTP port binding
  loadRuntimeSecrets().catch((err) => {
    console.warn('Nu s-au putut încărca secretele la pornire:', err?.message || err);
  });

  if (IS_DEV) {
    // HMR is disabled in AI Studio preview; serve a WebSocket-free /@vite/client shim
    // so Vite 8 client never attempts a failing WS connection on port 24678.
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) {
  return url;
}
export class ErrorOverlay {}
`);
    });

    let viteMiddleware = null;
    const viteReadyPromise = import('vite')
      .then(({ createServer: createViteServer }) =>
        createViteServer({
          server: {
            middlewareMode: true,
            hmr: false,
            ws: false,
            watch: {
              ignored: ['**/dist/**', '**/.siltv-*.json', '**/data/**'],
            },
          },
          appType: 'spa',
        })
      )
      .then((vite) => {
        viteMiddleware = vite.middlewares;
        return vite.middlewares;
      });

    app.use((req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      if (viteMiddleware) {
        return viteMiddleware(req, res, next);
      }
      viteReadyPromise
        .then((mw) => mw(req, res, next))
        .catch((err) => next(err));
    });
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use('/assets', express.static(path.join(distDir, 'assets'), { maxAge: '365d', immutable: true }));
    app.use(express.static(distDir, { maxAge: '1d', index: false }));
    app.use(async (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        try {
          const html = await seoManager.renderSpaHtmlWithSeo(req, indexFile);
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
          return res.status(200).send(html);
        } catch {
          return res.sendFile(indexFile);
        }
      }
      return res.status(404).send('Rulează mai întâi npm run build.');
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`SilTV server pornit pe http://${HOST}:${PORT} (${IS_DEV ? 'dev' : 'prod'})`);
  });
}

startServer().catch((err) => {
  console.error('Eroare critică la pornirea serverului:', err);
  process.exit(1);
});
