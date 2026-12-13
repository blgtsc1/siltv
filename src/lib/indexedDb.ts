import type { ChannelItem, EpgChannelMeta, EpgProgram, MovieItem, SeriesItem } from '@/types/siltv';

const DB_NAME = 'siltv_media_db_v1';
const DB_VERSION = 2;

export const EPG_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface EpgCacheMeta {
  id: 'current';
  url: string;
  updatedAt: number;
  expiresAt: number;
  channelCount: number;
  programCount: number;
}

const STORES = {
  channels: 'channels',
  movies: 'movies',
  series: 'series',
  epgPrograms: 'epgPrograms',
  epgChannels: 'epgChannels',
  epgMeta: 'epgMeta',
} as const;

type StoreName = (typeof STORES)[keyof typeof STORES];

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponibil în acest browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.channels)) {
        const s = db.createObjectStore(STORES.channels, { keyPath: 'id' });
        s.createIndex('sourceId', 'sourceId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.movies)) {
        const s = db.createObjectStore(STORES.movies, { keyPath: 'id' });
        s.createIndex('sourceId', 'sourceId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.series)) {
        const s = db.createObjectStore(STORES.series, { keyPath: 'id' });
        s.createIndex('sourceId', 'sourceId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.epgPrograms)) {
        const s = db.createObjectStore(STORES.epgPrograms, { keyPath: 'id' });
        s.createIndex('channelId', 'channelId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.epgChannels)) {
        db.createObjectStore(STORES.epgChannels, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.epgMeta)) {
        db.createObjectStore(STORES.epgMeta, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Eroare la deschiderea IndexedDB.'));
  });
}

async function putBatch<T>(storeName: StoreName, items: T[]): Promise<void> {
  if (items.length === 0) return;
  const db = await openDb();
  const CHUNK = 2000;
  for (let i = 0; i < items.length; i += CHUNK) {
    const slice = items.slice(i, i + CHUNK);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      for (const item of slice) {
        store.put(item);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error(`Eroare la scrierea în ${storeName}`));
    });
  }
}

async function getAllFromStore<T>(storeName: StoreName): Promise<T[]> {
  try {
    const db = await openDb();
    return await new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result || []) as T[]);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn(`IndexedDB read warning (${storeName}):`, err);
    return [];
  }
}

async function deleteBySource(storeName: 'channels' | 'movies' | 'series', sourceId: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const idx = store.index('sourceId');
      const req = idx.openCursor(IDBKeyRange.only(sourceId));
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          cursor.delete();
          cursor.continue();
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn(`IndexedDB deleteBySource warning (${storeName}):`, err);
  }
}

async function clearStore(storeName: StoreName): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn(`IndexedDB clearStore warning (${storeName}):`, err);
  }
}

export const mediaDb = {
  async saveSourceMedia(
    sourceId: string,
    channels: ChannelItem[],
    movies: MovieItem[],
    series: SeriesItem[]
  ): Promise<void> {
    await Promise.all([
      deleteBySource(STORES.channels, sourceId),
      deleteBySource(STORES.movies, sourceId),
      deleteBySource(STORES.series, sourceId),
    ]);
    await putBatch(STORES.channels, channels);
    await putBatch(STORES.movies, movies);
    await putBatch(STORES.series, series);
  },

  async removeSourceMedia(sourceId: string): Promise<void> {
    await Promise.all([
      deleteBySource(STORES.channels, sourceId),
      deleteBySource(STORES.movies, sourceId),
      deleteBySource(STORES.series, sourceId),
    ]);
  },

  async deleteChannelsByIds(channelIds: string[]): Promise<void> {
    if (channelIds.length === 0) return;
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORES.channels, 'readwrite');
        const store = tx.objectStore(STORES.channels);
        for (const id of channelIds) {
          store.delete(id);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (err) {
      console.warn('IndexedDB deleteChannelsByIds warning:', err);
    }
  },

  async putMovies(movies: MovieItem[]): Promise<void> {
    if (movies.length === 0) return;
    try {
      await putBatch(STORES.movies, movies);
    } catch (err) {
      console.warn('IndexedDB putMovies warning:', err);
    }
  },

  async deleteMoviesByIds(movieIds: string[]): Promise<void> {
    if (movieIds.length === 0) return;
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORES.movies, 'readwrite');
        const store = tx.objectStore(STORES.movies);
        for (const id of movieIds) {
          store.delete(id);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (err) {
      console.warn('IndexedDB deleteMoviesByIds warning:', err);
    }
  },

  async loadAllMedia(): Promise<{
    channels: ChannelItem[];
    movies: MovieItem[];
    series: SeriesItem[];
  }> {
    const [channels, movies, series] = await Promise.all([
      getAllFromStore<ChannelItem>(STORES.channels),
      getAllFromStore<MovieItem>(STORES.movies),
      getAllFromStore<SeriesItem>(STORES.series),
    ]);
    return { channels, movies, series };
  },

  async saveEpg(
    channels: EpgChannelMeta[],
    programs: EpgProgram[],
    sourceUrl = ''
  ): Promise<EpgCacheMeta> {
    const now = Date.now();
    const meta: EpgCacheMeta = {
      id: 'current',
      url: sourceUrl,
      updatedAt: now,
      expiresAt: now + EPG_CACHE_TTL_MS,
      channelCount: channels.length,
      programCount: programs.length,
    };
    await Promise.all([
      clearStore(STORES.epgChannels),
      clearStore(STORES.epgPrograms),
      clearStore(STORES.epgMeta),
    ]);
    await putBatch(STORES.epgChannels, channels);
    await putBatch(STORES.epgPrograms, programs);
    await putBatch(STORES.epgMeta, [meta]);
    return meta;
  },

  async loadEpg(): Promise<{
    channels: EpgChannelMeta[];
    programs: EpgProgram[];
    meta: EpgCacheMeta | null;
    isFresh: boolean;
  }> {
    const [channels, programs, metas] = await Promise.all([
      getAllFromStore<EpgChannelMeta>(STORES.epgChannels),
      getAllFromStore<EpgProgram>(STORES.epgPrograms),
      getAllFromStore<EpgCacheMeta>(STORES.epgMeta),
    ]);
    const meta = metas[0] || null;
    const now = Date.now();
    const isFresh = Boolean(
      meta &&
        programs.length > 0 &&
        now < meta.expiresAt &&
        now - meta.updatedAt < EPG_CACHE_TTL_MS
    );
    return { channels, programs, meta, isFresh };
  },

  async clearAll(): Promise<void> {
    await Promise.all([
      clearStore(STORES.channels),
      clearStore(STORES.movies),
      clearStore(STORES.series),
      clearStore(STORES.epgPrograms),
      clearStore(STORES.epgChannels),
      clearStore(STORES.epgMeta),
    ]);
  },
};

// Versioned safe localStorage helpers (never throws if full or unavailable)
const STORAGE_PREFIX = 'siltv_v1_';

export const safeStorage = {
  get<T>(key: string, fallback: T): T {
    try {
      if (typeof localStorage === 'undefined') return fallback;
      const raw = localStorage.getItem(STORAGE_PREFIX + key);
      if (!raw) return fallback;
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  },
  set(key: string, value: unknown): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
    } catch {
      // Ignore quota exceeded or private browsing errors gracefully
    }
  },
  remove(key: string): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.removeItem(STORAGE_PREFIX + key);
    } catch {
      // Ignore
    }
  },
  clearAll(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(STORAGE_PREFIX)) keysToRemove.push(k);
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    } catch {
      // Ignore
    }
  },
};
