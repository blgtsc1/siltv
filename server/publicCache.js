import fs from 'node:fs';
import path from 'node:path';

const FRESH_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const STALE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const ERROR_RETRY_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes
const QUERY_TIMEOUT_MS = 8000;
const CACHE_FILENAME = 'public-bootstrap-cache.json';

function createEmptyData() {
  return {
    config: {},
    configPages: [],
    defaultChannels: [],
    defaultCategories: [],
    defaultEpgSources: [],
    defaultMovies: [],
    defaultSeries: [],
    tvAddons: [],
    mediaReviews: [],
    pushNotifications: [],
  };
}

function normalizeFirestoreValue(val) {
  if (val === null || val === undefined) return val;
  if (typeof val !== 'object') return val;
  if (typeof val.toDate === 'function') {
    try {
      return val.toDate().toISOString();
    } catch {
      return null;
    }
  }
  if (val instanceof Date) {
    return val.toISOString();
  }
  if (Array.isArray(val)) {
    return val.map((item) => normalizeFirestoreValue(item));
  }
  const out = {};
  for (const [k, v] of Object.entries(val)) {
    out[k] = normalizeFirestoreValue(v);
  }
  return out;
}

function toTimestampMs(val) {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof val === 'object' && val !== null) {
    if (typeof val.toMillis === 'function') {
      try {
        const ms = val.toMillis();
        return Number.isFinite(ms) ? ms : 0;
      } catch {
        return 0;
      }
    }
    if (typeof val.seconds === 'number') {
      return val.seconds * 1000;
    }
  }
  return 0;
}

function makeHttpError(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

export function createPublicCache({
  dataDir,
  firebaseProjectId,
  hasServiceAccount,
  adminDb,
  firestoreRestBase,
  fromFirestoreDoc,
}) {
  const cacheFilePath = path.resolve(dataDir, CACHE_FILENAME);
  const tmpFilePath = `${cacheFilePath}.tmp`;

  let memCache = null;
  let lastErrorAt = 0;
  let inFlightRefresh = null;
  let inFlightReviewsRefresh = null;

  function buildEmptyShell() {
    return {
      ok: true,
      version: '0',
      fetchedAt: 0,
      hydrated: false,
      degraded: true,
      source: 'degraded-empty',
      data: createEmptyData(),
    };
  }

  function loadFromDisk() {
    try {
      if (!fs.existsSync(cacheFilePath)) return;
      const raw = fs.readFileSync(cacheFilePath, 'utf8');
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (
        parsed &&
        typeof parsed.fetchedAt === 'number' &&
        parsed.fetchedAt > 0 &&
        parsed.data &&
        typeof parsed.data === 'object'
      ) {
        memCache = {
          ok: true,
          version: String(parsed.version || parsed.fetchedAt),
          fetchedAt: parsed.fetchedAt,
          hydrated: true,
          degraded: false,
          source: 'disk',
          data: {
            ...createEmptyData(),
            ...parsed.data,
            config: parsed.data.config && typeof parsed.data.config === 'object' ? parsed.data.config : {},
            configPages: Array.isArray(parsed.data.configPages) ? parsed.data.configPages : [],
            defaultChannels: Array.isArray(parsed.data.defaultChannels) ? parsed.data.defaultChannels : [],
            defaultCategories: Array.isArray(parsed.data.defaultCategories) ? parsed.data.defaultCategories : [],
            defaultEpgSources: Array.isArray(parsed.data.defaultEpgSources) ? parsed.data.defaultEpgSources : [],
            defaultMovies: Array.isArray(parsed.data.defaultMovies) ? parsed.data.defaultMovies : [],
            defaultSeries: Array.isArray(parsed.data.defaultSeries) ? parsed.data.defaultSeries : [],
            tvAddons: Array.isArray(parsed.data.tvAddons) ? parsed.data.tvAddons : [],
            mediaReviews: Array.isArray(parsed.data.mediaReviews) ? parsed.data.mediaReviews : [],
            pushNotifications: Array.isArray(parsed.data.pushNotifications) ? parsed.data.pushNotifications : [],
          },
        };
      }
    } catch (err) {
      console.warn('[publicCache] Could not load disk cache:', err?.message || err);
    }
  }

  function saveToDisk(snapshot) {
    try {
      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true });
      }
      const payload = JSON.stringify({
        version: snapshot.version,
        fetchedAt: snapshot.fetchedAt,
        data: snapshot.data,
      });
      fs.writeFileSync(tmpFilePath, payload, 'utf8');
      fs.renameSync(tmpFilePath, cacheFilePath);
    } catch (err) {
      console.warn('[publicCache] Could not save disk cache:', err?.message || err);
    }
  }

  function buildAuthHeaders(bearerToken) {
    const headers = { 'Content-Type': 'application/json' };
    if (bearerToken) {
      headers.Authorization = `Bearer ${bearerToken}`;
    }
    return headers;
  }

  async function fetchConfigCollection(bearerToken) {
    if (!firebaseProjectId) {
      throw makeHttpError('FIREBASE_PROJECT_ID is not configured', 503);
    }
    if (hasServiceAccount && adminDb) {
      const snap = await adminDb.collection('config').get();
      const map = {};
      snap.docs.forEach((d) => {
        map[d.id] = normalizeFirestoreValue(d.data());
      });
      return map;
    }
    const headers = {};
    if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
    const res = await fetch(`${firestoreRestBase()}/config?pageSize=50`, {
      headers,
      signal: AbortSignal.timeout(QUERY_TIMEOUT_MS),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw makeHttpError(`Firestore config GET failed (${res.status}): ${body.slice(0, 160)}`, res.status);
    }
    const json = await res.json();
    const map = {};
    for (const d of json.documents || []) {
      const parts = String(d.name || '').split('/');
      const docId = parts[parts.length - 1];
      if (!docId) continue;
      map[docId] = normalizeFirestoreValue(fromFirestoreDoc(d) || {});
    }
    return map;
  }

  async function runPublicCollectionQuery(colId, whereSpec, limit, bearerToken) {
    if (!firebaseProjectId) {
      throw makeHttpError('FIREBASE_PROJECT_ID is not configured', 503);
    }
    if (hasServiceAccount && adminDb) {
      let ref = adminDb.collection(colId);
      if (whereSpec?.op === 'EQUAL') {
        ref = ref.where(whereSpec.field, '==', whereSpec.boolValue);
      } else if (whereSpec?.op === 'IN') {
        ref = ref.where(whereSpec.field, 'in', whereSpec.stringValues);
      }
      if (limit > 0) {
        ref = ref.limit(limit);
      }
      const snap = await ref.get();
      return snap.docs.map((d) => {
        const normalized = normalizeFirestoreValue(d.data() || {});
        if (colId === 'configPages') {
          return { slug: normalized.slug || d.id, ...normalized };
        }
        return { id: normalized.id || d.id, ...normalized };
      });
    }

    const structuredQuery = {
      from: [{ collectionId: colId }],
    };
    if (whereSpec?.op === 'EQUAL') {
      structuredQuery.where = {
        fieldFilter: {
          field: { fieldPath: whereSpec.field },
          op: 'EQUAL',
          value: { booleanValue: Boolean(whereSpec.boolValue) },
        },
      };
    } else if (whereSpec?.op === 'IN') {
      structuredQuery.where = {
        fieldFilter: {
          field: { fieldPath: whereSpec.field },
          op: 'IN',
          value: {
            arrayValue: {
              values: (whereSpec.stringValues || []).map((s) => ({ stringValue: String(s) })),
            },
          },
        },
      };
    }
    if (limit > 0) {
      structuredQuery.limit = limit;
    }

    const res = await fetch(`${firestoreRestBase()}:runQuery`, {
      method: 'POST',
      headers: buildAuthHeaders(bearerToken),
      body: JSON.stringify({ structuredQuery }),
      signal: AbortSignal.timeout(QUERY_TIMEOUT_MS),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw makeHttpError(`Firestore runQuery ${colId} failed (${res.status}): ${body.slice(0, 160)}`, res.status);
    }
    const rows = await res.json();
    if (!Array.isArray(rows)) return [];
    const items = [];
    for (const r of rows) {
      if (!r || !r.document) continue;
      const parts = String(r.document.name || '').split('/');
      const docId = parts[parts.length - 1];
      const normalized = normalizeFirestoreValue(fromFirestoreDoc(r.document) || {});
      if (colId === 'configPages') {
        items.push({ slug: normalized.slug || docId, ...normalized });
      } else {
        items.push({ id: normalized.id || docId, ...normalized });
      }
    }
    return items;
  }

  function sortReviews(list) {
    return list
      .filter((r) => r && r.id && r.mediaKey && typeof r.rating === 'number')
      .sort(
        (a, b) =>
          toTimestampMs(b.updatedAt || b.createdAt) -
          toTimestampMs(a.updatedAt || a.createdAt)
      );
  }

  async function refreshNow({ force = false, bearerToken = null } = {}) {
    if (inFlightRefresh) return inFlightRefresh;
    const now = Date.now();
    if (!force && lastErrorAt > 0 && now - lastErrorAt < ERROR_RETRY_COOLDOWN_MS) {
      return {
        refreshed: false,
        error: makeHttpError('Cooldown active after recent Firestore error', 503),
        snapshot: memCache || buildEmptyShell(),
      };
    }

    inFlightRefresh = (async () => {
      try {
        const [
          config,
          configPages,
          defaultChannels,
          defaultCategories,
          defaultEpgSources,
          defaultMovies,
          defaultSeries,
          tvAddons,
          mediaReviewsRaw,
          pushNotificationsRaw,
        ] = await Promise.all([
          fetchConfigCollection(bearerToken),
          runPublicCollectionQuery('configPages', { field: 'published', op: 'EQUAL', boolValue: true }, 100, bearerToken),
          runPublicCollectionQuery('defaultChannels', { field: 'enabled', op: 'EQUAL', boolValue: true }, 1000, bearerToken),
          runPublicCollectionQuery('defaultCategories', { field: 'hidden', op: 'EQUAL', boolValue: false }, 200, bearerToken),
          runPublicCollectionQuery('defaultEpgSources', { field: 'enabled', op: 'EQUAL', boolValue: true }, 100, bearerToken),
          runPublicCollectionQuery('defaultMovies', { field: 'enabled', op: 'EQUAL', boolValue: true }, 1000, bearerToken),
          runPublicCollectionQuery('defaultSeries', { field: 'enabled', op: 'EQUAL', boolValue: true }, 500, bearerToken),
          runPublicCollectionQuery('tvAddons', { field: 'enabled', op: 'EQUAL', boolValue: true }, 100, bearerToken),
          runPublicCollectionQuery('mediaReviews', { field: 'mediaType', op: 'IN', stringValues: ['movie', 'series'] }, 500, bearerToken),
          runPublicCollectionQuery('pushNotifications', { field: 'published', op: 'EQUAL', boolValue: true }, 100, bearerToken),
        ]);

        defaultChannels.sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
        defaultCategories.sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
        defaultMovies.sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
        defaultSeries.sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
        tvAddons.sort((a, b) => {
          if (Boolean(a.featured) !== Boolean(b.featured)) return a.featured ? -1 : 1;
          return (Number(a.order) || 0) - (Number(b.order) || 0);
        });
        const mediaReviews = sortReviews(mediaReviewsRaw);
        const pushNotifications = pushNotificationsRaw
          .filter((n) => n && n.id && n.title)
          .sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt))
          .slice(0, 50);

        const fetchedAt = Date.now();
        const snapshot = {
          ok: true,
          version: String(fetchedAt),
          fetchedAt,
          hydrated: true,
          degraded: false,
          source: 'memory',
          data: {
            config,
            configPages,
            defaultChannels,
            defaultCategories,
            defaultEpgSources,
            defaultMovies,
            defaultSeries,
            tvAddons,
            mediaReviews,
            pushNotifications,
          },
        };

        memCache = snapshot;
        lastErrorAt = 0;
        saveToDisk(snapshot);
        return { refreshed: true, snapshot };
      } catch (err) {
        lastErrorAt = Date.now();
        const status = err?.status || err?.code || 'unknown';
        console.warn(`[publicCache] Refresh failed (status=${status}); keeping cached snapshot & cooling down 5m`);
        return {
          refreshed: false,
          error: err,
          snapshot: memCache || buildEmptyShell(),
        };
      } finally {
        inFlightRefresh = null;
      }
    })();

    return inFlightRefresh;
  }

  async function refreshReviewsOnly({ bearerToken = null } = {}) {
    if (inFlightReviewsRefresh) return inFlightReviewsRefresh;
    inFlightReviewsRefresh = (async () => {
      try {
        const raw = await runPublicCollectionQuery(
          'mediaReviews',
          { field: 'mediaType', op: 'IN', stringValues: ['movie', 'series'] },
          500,
          bearerToken
        );
        const mediaReviews = sortReviews(raw);
        if (memCache && memCache.hydrated) {
          const nextVersion = String(Date.now());
          memCache = {
            ...memCache,
            version: nextVersion,
            data: {
              ...memCache.data,
              mediaReviews,
            },
          };
          saveToDisk(memCache);
        }
        return { refreshed: true, mediaReviews };
      } catch (err) {
        const status = err?.status || err?.code || 'unknown';
        console.warn(`[publicCache] Reviews refresh failed (status=${status})`);
        return {
          refreshed: false,
          error: err,
          mediaReviews: memCache?.data?.mediaReviews || [],
        };
      } finally {
        inFlightReviewsRefresh = null;
      }
    })();
    return inFlightReviewsRefresh;
  }

  async function getSnapshot() {
    const now = Date.now();
    if (memCache) {
      const age = now - memCache.fetchedAt;
      if (age < FRESH_TTL_MS) {
        return {
          ...memCache,
          source: memCache.source || 'memory',
          degraded: false,
        };
      }
      const isVeryStale = age >= STALE_TTL_MS;
      if (!inFlightRefresh && now - lastErrorAt >= ERROR_RETRY_COOLDOWN_MS) {
        refreshNow().catch(() => {});
      }
      return {
        ...memCache,
        source: isVeryStale ? 'stale-cache' : 'stale-cache',
        degraded: lastErrorAt > memCache.fetchedAt,
      };
    }

    if (now - lastErrorAt < ERROR_RETRY_COOLDOWN_MS) {
      return buildEmptyShell();
    }

    const result = await refreshNow();
    return result.snapshot || buildEmptyShell();
  }

  function invalidateAndRefresh({ bearerToken = null } = {}) {
    return refreshNow({ force: true, bearerToken });
  }

  function getSectionPayload(snapshot, section = 'all') {
    const data = snapshot?.data || createEmptyData();
    switch (section) {
      case 'config':
        return {
          config: data.config,
          configPages: data.configPages,
        };
      case 'reviews':
        return {
          mediaReviews: data.mediaReviews,
        };
      case 'addons':
        return {
          tvAddons: data.tvAddons,
        };
      case 'notifications':
        return {
          pushNotifications: data.pushNotifications,
        };
      case 'all':
      default:
        return data;
    }
  }

  // Hydrate synchronously from disk on startup
  loadFromDisk();

  return {
    getSnapshot,
    refreshNow,
    refreshReviewsOnly,
    invalidateAndRefresh,
    getSectionPayload,
    cacheFilePath,
  };
}
