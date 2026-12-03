import { create } from 'zustand';
import { isEffectId, type EffectId } from '../lib/photoEffects';
import { isRecord } from '../lib/safe';

// Photo Booth pictures live in IndexedDB as JPEG Blobs and never leave the
// browser. Metadata and blobs are separate object stores so listing the tray
// doesn't drag every image into memory. When IndexedDB is unavailable
// (private windows, blocked storage) we fall back to an in-memory backend for
// the session and flag `persistent: false` so the UI can say so.

export type PhotoKind = 'photo' | 'strip';

export interface PhotoMeta {
  id: string;
  createdAt: number;
  effect: EffectId;
  kind: PhotoKind;
  /** Blob size in bytes. */
  size: number;
}

export interface PhotoBackend {
  persistent: boolean;
  listMeta(): Promise<unknown[]>;
  getBlob(id: string): Promise<Blob | undefined>;
  put(meta: PhotoMeta, blob: Blob): Promise<void>;
  remove(id: string): Promise<void>;
}

/** Validate one untrusted metadata record; returns null for anything unusable. */
export function sanitizeMeta(raw: unknown): PhotoMeta | null {
  if (!isRecord(raw)) return null;
  const { id, createdAt, effect, kind, size } = raw;
  if (typeof id !== 'string' || id.length === 0 || id.length > 128) return null;
  if (typeof createdAt !== 'number' || !Number.isFinite(createdAt)) return null;
  return {
    id,
    createdAt,
    effect: isEffectId(effect) ? effect : 'normal',
    kind: kind === 'strip' ? 'strip' : 'photo',
    size: typeof size === 'number' && Number.isFinite(size) && size >= 0 ? Math.floor(size) : 0,
  };
}

/** Sanitize, drop duplicate ids (first wins), and order oldest → newest. */
export function sanitizeMetaList(raw: unknown): PhotoMeta[] {
  const seen = new Set<string>();
  const out: PhotoMeta[] = [];
  for (const r of Array.isArray(raw) ? raw : []) {
    const m = sanitizeMeta(r);
    if (!m || seen.has(m.id)) continue;
    seen.add(m.id);
    out.push(m);
  }
  return out.sort((a, b) => a.createdAt - b.createdAt);
}

// ── Backends ─────────────────────────────────────────────────────────────

export function createMemoryBackend(seed?: { meta?: unknown[]; blobs?: Map<string, Blob> }): PhotoBackend {
  const meta = new Map<string, unknown>();
  for (const m of seed?.meta ?? []) {
    const id = isRecord(m) && typeof m.id === 'string' ? m.id : `bad-${meta.size}`;
    meta.set(id, m);
  }
  const blobs = new Map<string, Blob>(seed?.blobs ?? []);
  return {
    persistent: false,
    listMeta: async () => [...meta.values()],
    getBlob: async id => blobs.get(id),
    put: async (m, blob) => {
      meta.set(m.id, m);
      blobs.set(m.id, blob);
    },
    remove: async id => {
      meta.delete(id);
      blobs.delete(id);
    },
  };
}

const DB_NAME = 'os.akhileshw.xyz:photos';
const META = 'meta';
const BLOBS = 'blobs';

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

async function openIdbBackend(): Promise<PhotoBackend> {
  if (typeof indexedDB === 'undefined') throw new Error('IndexedDB unavailable');
  const open = indexedDB.open(DB_NAME, 1);
  open.onupgradeneeded = () => {
    const db = open.result;
    if (!db.objectStoreNames.contains(META)) db.createObjectStore(META, { keyPath: 'id' });
    if (!db.objectStoreNames.contains(BLOBS)) db.createObjectStore(BLOBS);
  };
  const db = await req(open);
  return {
    persistent: true,
    listMeta: () => req(db.transaction(META).objectStore(META).getAll()),
    getBlob: async id => {
      const v: unknown = await req(db.transaction(BLOBS).objectStore(BLOBS).get(id));
      return v instanceof Blob ? v : undefined;
    },
    put: async (m, blob) => {
      const tx = db.transaction([META, BLOBS], 'readwrite');
      tx.objectStore(META).put(m);
      tx.objectStore(BLOBS).put(blob, m.id);
      await done(tx);
    },
    remove: async id => {
      const tx = db.transaction([META, BLOBS], 'readwrite');
      tx.objectStore(META).delete(id);
      tx.objectStore(BLOBS).delete(id);
      await done(tx);
    },
  };
}

// ── Store ────────────────────────────────────────────────────────────────

export interface PhotosState {
  /** Oldest → newest. */
  photos: PhotoMeta[];
  ready: boolean;
  /** False when we fell back to session-only memory storage. */
  persistent: boolean;
  hydrate: () => Promise<void>;
  add: (blob: Blob, info: { effect: EffectId; kind: PhotoKind; createdAt?: number }) => Promise<PhotoMeta>;
  remove: (id: string) => Promise<void>;
  getBlob: (id: string) => Promise<Blob | undefined>;
}

let idCounter = 0;
function newId(now: number): string {
  idCounter += 1;
  return `p-${now.toString(36)}-${idCounter.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createPhotosStore(openBackend: () => Promise<PhotoBackend>) {
  let backend: Promise<PhotoBackend> | null = null;
  const getBackend = () =>
    (backend ??= openBackend().catch(() => createMemoryBackend()));
  let hydrating: Promise<void> | null = null;

  return create<PhotosState>()((set, get) => ({
    photos: [],
    ready: false,
    persistent: true,

    hydrate: () =>
      (hydrating ??= (async () => {
        const b = await getBackend();
        let raw: unknown[] = [];
        try {
          raw = await b.listMeta();
        } catch {
          raw = [];
        }
        // Keep anything added while we were loading.
        const loaded = sanitizeMetaList(raw);
        const known = new Set(loaded.map(m => m.id));
        const pending = get().photos.filter(m => !known.has(m.id));
        set({ photos: [...loaded, ...pending], ready: true, persistent: b.persistent });
      })()),

    add: async (blob, info) => {
      const b = await getBackend();
      const createdAt = info.createdAt ?? Date.now();
      const meta: PhotoMeta = { id: newId(createdAt), createdAt, effect: info.effect, kind: info.kind, size: blob.size };
      try {
        await b.put(meta, blob);
      } catch {
        // Quota or a revoked database: the picture still shows for this session.
        backend = Promise.resolve(createMemoryBackend());
        await (await backend).put(meta, blob);
        set({ persistent: false });
      }
      set(s => ({ photos: [...s.photos, meta] }));
      return meta;
    },

    remove: async id => {
      if (!get().photos.some(p => p.id === id)) return;
      const b = await getBackend();
      try {
        await b.remove(id);
      } catch {
        /* the row may already be gone; the list is what the user sees */
      }
      set(s => ({ photos: s.photos.filter(p => p.id !== id) }));
    },

    getBlob: async id => {
      const b = await getBackend();
      try {
        return await b.getBlob(id);
      } catch {
        return undefined;
      }
    },
  }));
}

export const usePhotosStore = createPhotosStore(openIdbBackend);

/** "Photo 2026-12-01 19.42" — the Finder-style name for a picture. */
export function photoBaseName(m: Pick<PhotoMeta, 'createdAt' | 'kind'>): string {
  const d = new Date(m.createdAt);
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}`;
  return `${m.kind === 'strip' ? 'Strip' : 'Photo'} ${stamp}`;
}

/** Display names for a list of photos, de-duplicated with " 2", " 3"… suffixes. */
export function photoNames(photos: readonly PhotoMeta[]): Map<string, string> {
  const counts = new Map<string, number>();
  const out = new Map<string, string>();
  for (const m of photos) {
    const base = photoBaseName(m);
    const n = (counts.get(base) ?? 0) + 1;
    counts.set(base, n);
    out.set(m.id, n === 1 ? base : `${base} ${n}`);
  }
  return out;
}
