import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  createMemoryBackend,
  createPhotosStore,
  photoNames,
  sanitizeMeta,
  sanitizeMetaList,
  type PhotoBackend,
} from '../src/store/photosStore';
import { isEffectId } from '../src/lib/photoEffects';
import { PROTO_KEYS } from './helpers/arb';

const blob = (n: number) => new Blob([new Uint8Array(n)], { type: 'image/jpeg' });

function setup(seed?: Parameters<typeof createMemoryBackend>[0]) {
  const backend = createMemoryBackend(seed);
  const store = createPhotosStore(async () => backend);
  return { backend, store };
}

async function storedIds(b: PhotoBackend): Promise<string[]> {
  const raw = await b.listMeta();
  return raw.map(m => (m as { id: string }).id).sort();
}

type Op = { k: 'add'; size: number; strip: boolean } | { k: 'remove'; i: number } | { k: 'removeUnknown'; id: string };
const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ k: fc.constant('add' as const), size: fc.nat(2048), strip: fc.boolean() }),
  fc.record({ k: fc.constant('remove' as const), i: fc.nat(20) }),
  fc.record({ k: fc.constant('removeUnknown' as const), id: fc.oneof(fc.string(), fc.constantFrom(...PROTO_KEYS)) })
);

describe('photosStore', () => {
  it('list and backend stay in bijection under random add/remove; blobs round-trip', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(opArb, { maxLength: 25 }), async ops => {
        const { backend, store } = setup();
        await store.getState().hydrate();
        const sizes = new Map<string, number>();
        for (const op of ops) {
          const s = store.getState();
          if (op.k === 'add') {
            const m = await s.add(blob(op.size), { effect: 'sepia', kind: op.strip ? 'strip' : 'photo' });
            sizes.set(m.id, op.size);
            expect(m.size).toBe(op.size);
          } else if (op.k === 'remove') {
            const target = s.photos[op.i % Math.max(1, s.photos.length)];
            if (target) {
              await s.remove(target.id);
              sizes.delete(target.id);
            }
          } else {
            const before = s.photos;
            if (!before.some(p => p.id === op.id)) {
              await s.remove(op.id);
              expect(store.getState().photos).toBe(before);
            }
          }
          const ids = store.getState().photos.map(p => p.id);
          expect(new Set(ids).size).toBe(ids.length);
          expect([...ids].sort()).toEqual(await storedIds(backend));
          expect([...ids].sort()).toEqual([...sizes.keys()].sort());
        }
        for (const p of store.getState().photos) expect((await store.getState().getBlob(p.id))?.size).toBe(sizes.get(p.id));
      }),
      { numRuns: 60 }
    );
  });

  it('deleting an unknown id is a no-op (store and backend unchanged)', async () => {
    const { backend, store } = setup();
    await store.getState().hydrate();
    await store.getState().add(blob(10), { effect: 'normal', kind: 'photo' });
    const before = store.getState().photos;
    for (const id of ['nope', '', ...PROTO_KEYS]) await store.getState().remove(id);
    expect(store.getState().photos).toBe(before);
    expect((await backend.listMeta()).length).toBe(1);
  });

  it('rehydrating garbage metadata yields only valid, unique, time-ordered records', async () => {
    const garbageArb = fc.oneof(
      fc.anything(),
      fc.record({
        id: fc.oneof(fc.string(), fc.constantFrom(...PROTO_KEYS), fc.integer(), fc.constant(null)),
        createdAt: fc.oneof(fc.double(), fc.integer(), fc.string(), fc.constant(NaN), fc.constant(Infinity)),
        effect: fc.oneof(fc.constantFrom('sepia', 'xray', 'constructor', '__proto__', ''), fc.anything()),
        kind: fc.oneof(fc.constantFrom('photo', 'strip', 'video'), fc.anything()),
        size: fc.oneof(fc.integer(), fc.double(), fc.string()),
      }, { requiredKeys: [] })
    );
    await fc.assert(
      fc.asyncProperty(fc.array(garbageArb, { maxLength: 20 }), async raw => {
        const { store } = setup({ meta: raw });
        await store.getState().hydrate();
        const { photos, ready } = store.getState();
        expect(ready).toBe(true);
        expect(new Set(photos.map(p => p.id)).size).toBe(photos.length);
        for (const [i, p] of photos.entries()) {
          expect(typeof p.id).toBe('string');
          expect(p.id.length).toBeGreaterThan(0);
          expect(Number.isFinite(p.createdAt)).toBe(true);
          expect(isEffectId(p.effect)).toBe(true);
          expect(['photo', 'strip']).toContain(p.kind);
          expect(Number.isInteger(p.size) && p.size >= 0).toBe(true);
          if (i > 0) expect(p.createdAt).toBeGreaterThanOrEqual(photos[i - 1].createdAt);
        }
      }),
      { numRuns: 300 }
    );
  });

  it('sanitizeMeta keeps valid records intact and is idempotent', () => {
    const ok = { id: 'p-1', createdAt: 1700000000000, effect: 'xray', kind: 'strip', size: 123 };
    expect(sanitizeMeta(ok)).toEqual(ok);
    fc.assert(
      fc.property(fc.anything(), raw => {
        const once = sanitizeMeta(raw);
        if (once) expect(sanitizeMeta(once)).toEqual(once);
      })
    );
    expect(sanitizeMetaList('nope')).toEqual([]);
  });

  it('falls back to session memory when the database cannot open', async () => {
    const store = createPhotosStore(() => Promise.reject(new Error('blocked')));
    await store.getState().hydrate();
    expect(store.getState().persistent).toBe(false);
    const m = await store.getState().add(blob(5), { effect: 'normal', kind: 'photo' });
    expect(store.getState().photos.map(p => p.id)).toEqual([m.id]);
    expect((await store.getState().getBlob(m.id))?.size).toBe(5);
  });

  it('a failing write still keeps the picture for the session', async () => {
    const backend: PhotoBackend = { ...createMemoryBackend(), persistent: true, put: () => Promise.reject(new Error('quota')) };
    const store = createPhotosStore(async () => backend);
    await store.getState().hydrate();
    const m = await store.getState().add(blob(7), { effect: 'normal', kind: 'photo' });
    expect(store.getState().persistent).toBe(false);
    expect((await store.getState().getBlob(m.id))?.size).toBe(7);
  });

  it('photoNames are unique even for pictures taken in the same minute', () => {
    fc.assert(
      fc.property(fc.array(fc.record({ t: fc.integer({ min: 0, max: 3 }), strip: fc.boolean() }), { maxLength: 30 }), xs => {
        const photos = xs.map((x, i) => ({ id: `p${i}`, createdAt: 1764600000000 + x.t * 1000, effect: 'normal' as const, kind: x.strip ? ('strip' as const) : ('photo' as const), size: 1 }));
        const names = photoNames(photos);
        expect(names.size).toBe(photos.length);
        expect(new Set(names.values()).size).toBe(photos.length);
        for (const p of photos) expect(names.get(p.id)).toMatch(p.kind === 'strip' ? /^Strip \d{4}-\d\d-\d\d \d\d\.\d\d( \d+)?$/ : /^Photo \d{4}-\d\d-\d\d \d\d\.\d\d( \d+)?$/);
      })
    );
  });
});
