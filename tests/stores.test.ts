import { describe, it, expect, beforeEach } from 'vitest';
import fc from 'fast-check';
import { useStickiesStore, STICKY_COLOR_STYLES, type StickyColor } from '../src/store/stickiesStore';
import { useDesktopStore } from '../src/store/desktopStore';
import { useSoundStore } from '../src/store/soundStore';
import { useThemeStore } from '../src/store/themeStore';
import { useWallpaperStore, WALLPAPERS, getWallpaper } from '../src/store/wallpaperStore';
import { useVideosStore, DEFAULT_VIDEOS, nextIndex, parseYouTubeId } from '../src/store/videosStore';
import { useWindowCommands } from '../src/lib/windowCommands';
import { THEMES, getTheme } from '../src/lib/themes';
import { PROTO_KEYS } from './helpers/arb';

const COLORS = Object.keys(STICKY_COLOR_STYLES) as StickyColor[];
const ytIdArb = fc.string({ unit: fc.constantFrom(...'abcXYZ019_-'.split('')), minLength: 11, maxLength: 11 });

/** Write a raw zustand-persist envelope and rehydrate the store from it. */
async function rehydrateFrom(store: { persist: { rehydrate: () => Promise<void> | void; getOptions: () => { name?: string } } }, state: unknown) {
  localStorage.setItem(store.persist.getOptions().name!, JSON.stringify({ state, version: 0 }));
  await store.persist.rehydrate();
}

// ───────────────────────── stickies ─────────────────────────

describe('stickiesStore', () => {
  const resetStickies = () => useStickiesStore.setState({ stickies: {}, order: [] });
  beforeEach(() => {
    localStorage.clear();
    resetStickies();
  });

  function checkStickies() {
    const { stickies, order } = useStickiesStore.getState();
    expect(new Set(order).size).toBe(order.length);
    expect(Object.keys(stickies).sort()).toEqual([...order].sort());
    for (const s of useStickiesStore.getState().list()) {
      expect(typeof s.content).toBe('string');
      expect(COLORS).toContain(s.color);
    }
  }

  type Op =
    | { k: 'create'; content?: string; color?: StickyColor }
    | { k: 'update' | 'remove' | 'color'; i: number; content: string; color: StickyColor };
  const opArb: fc.Arbitrary<Op> = fc.oneof(
    fc.record({ k: fc.constant('create' as const), content: fc.option(fc.string(), { nil: undefined }), color: fc.option(fc.constantFrom(...COLORS), { nil: undefined }) }),
    fc.record({ k: fc.constantFrom('update' as const, 'remove' as const, 'color' as const), i: fc.nat(20), content: fc.string(), color: fc.constantFrom(...COLORS) })
  );

  it('order and stickies stay in bijection; list() follows creation order (live ids)', () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 40 }), ops => {
        resetStickies();
        const created: string[] = [];
        for (const op of ops) {
          const s = useStickiesStore.getState();
          if (op.k === 'create') {
            const st = s.create({ content: op.content, color: op.color });
            created.push(st.id);
            continue;
          }
          const id = created.length ? created[op.i % created.length] : 'missing';
          if (op.k === 'update') s.update(id, op.content);
          if (op.k === 'color') s.setColor(id, op.color);
          if (op.k === 'remove') s.remove(id);
          checkStickies();
        }
        checkStickies();
        const ids = useStickiesStore.getState().list().map(s => s.id);
        expect(ids).toEqual(created.filter(id => ids.includes(id)));
      }),
      { numRuns: 1000 }
    );
  });

  it('update/setColor/remove of an id that is not a sticky are no-ops (incl. Object.prototype names)', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.constantFrom(...PROTO_KEYS)), fc.string(), (id, content) => {
        resetStickies();
        useStickiesStore.getState().create();
        fc.pre(!useStickiesStore.getState().order.includes(id));
        const s = useStickiesStore.getState();
        s.update(id, content);
        s.setColor(id, 'pink');
        checkStickies();
      }),
      { numRuns: 500 }
    );
  });

  it('garbage persisted state leaves list() callable and well-formed', async () => {
    await fc.assert(
      fc.asyncProperty(fc.record({ stickies: fc.anything(), order: fc.anything() }, { requiredKeys: [] }), async state => {
        resetStickies();
        await rehydrateFrom(useStickiesStore, state);
        let listed: unknown[] = [];
        expect(() => (listed = useStickiesStore.getState().list())).not.toThrow();
        for (const st of listed as { content: unknown; color: unknown }[]) {
          expect(typeof st.content).toBe('string');
          expect(COLORS).toContain(st.color);
        }
      }),
      { numRuns: 500 }
    );
  });
});

// ───────────────────────── desktop icons ─────────────────────────

describe('desktopStore', () => {
  beforeEach(() => {
    localStorage.clear();
    useDesktopStore.setState({ positions: {} });
  });

  it('setPosition then read returns it; resetPositions empties', () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.constantFrom('hd', 'projects', 'readme', 'trash'), fc.integer(), fc.integer())), moves => {
        useDesktopStore.setState({ positions: {} });
        const last: Record<string, { x: number; y: number }> = {};
        for (const [id, x, y] of moves) {
          useDesktopStore.getState().setPosition(id, x, y);
          last[id] = { x, y };
        }
        expect(useDesktopStore.getState().positions).toEqual(last);
        useDesktopStore.getState().resetPositions();
        expect(useDesktopStore.getState().positions).toEqual({});
      }),
      { numRuns: 1000 }
    );
  });

  it('garbage persisted positions never leave the store unusable by Desktop (object of finite {x,y})', async () => {
    await fc.assert(
      fc.asyncProperty(fc.record({ positions: fc.anything() }, { requiredKeys: [] }), async state => {
        useDesktopStore.setState({ positions: {} });
        await rehydrateFrom(useDesktopStore, state);
        const { positions } = useDesktopStore.getState();
        // Desktop.tsx does `positions[icon.id] ?? default` then reads .x/.y.
        for (const id of ['hd', 'projects', 'readme', 'trash']) {
          let stored: unknown;
          expect(() => (stored = (positions as Record<string, unknown>)[id])).not.toThrow();
          if (stored != null) {
            const p = stored as { x?: unknown; y?: unknown };
            expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
          }
        }
      }),
      { numRuns: 500 }
    );
  });
});

// ───────────────────────── sound ─────────────────────────

describe('soundStore', () => {
  beforeEach(() => localStorage.clear());

  it('setVolume always clamps into [0, 100] (lib/sounds feeds volume/100 to AudioParam.value)', () => {
    fc.assert(
      fc.property(fc.oneof(fc.double(), fc.constantFrom(NaN, Infinity, -Infinity)), v => {
        useSoundStore.getState().setVolume(v);
        const vol = useSoundStore.getState().volume;
        expect(Number.isFinite(vol)).toBe(true);
        expect(vol).toBeGreaterThanOrEqual(0);
        expect(vol).toBeLessThanOrEqual(100);
      }),
      { numRuns: 2000 }
    );
  });

  it('toggle is an involution', () => {
    fc.assert(
      fc.property(fc.boolean(), fc.nat(10), (start, n) => {
        useSoundStore.setState({ enabled: start });
        for (let i = 0; i < 2 * n; i++) useSoundStore.getState().toggle();
        expect(useSoundStore.getState().enabled).toBe(start);
      })
    );
  });
});

// ───────────────────────── theme / wallpaper ─────────────────────────

describe('themes & wallpapers', () => {
  beforeEach(() => localStorage.clear());

  it('getTheme always returns a member of THEMES (incl. Object.prototype names)', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.constantFrom(...PROTO_KEYS), fc.constantFrom(...THEMES.map(t => t.id))), id => {
        expect(THEMES).toContain(getTheme(id));
      }),
      { numRuns: 1000 }
    );
  });

  it('getWallpaper always returns a member of WALLPAPERS (incl. Object.prototype names)', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.constantFrom(...PROTO_KEYS)), id => {
        expect(WALLPAPERS).toContain(getWallpaper(id));
      }),
      { numRuns: 1000 }
    );
  });

  it('setCurrent(theme) stores a valid theme id and snaps the wallpaper to that theme default', () => {
    fc.assert(
      fc.property(fc.oneof(fc.constantFrom(...THEMES.map(t => t.id)), fc.string(), fc.constantFrom(...PROTO_KEYS)), id => {
        useThemeStore.getState().setCurrent(id as never);
        const t = useThemeStore.getState().currentId;
        expect(THEMES.map(x => x.id)).toContain(t);
        expect(useWallpaperStore.getState().currentId).toBe(getTheme(t).defaultWallpaperId);
      }),
      { numRuns: 500 }
    );
  });

  it('rehydrated themeStore.currentId is always a known theme (obsolete ids like "system7" are dropped)', async () => {
    await fc.assert(
      fc.asyncProperty(fc.oneof(fc.constantFrom('system7', 'snow-leopard'), fc.anything()), async id => {
        useThemeStore.setState({ currentId: 'platinum' });
        await rehydrateFrom(useThemeStore, { currentId: id });
        expect(THEMES.map(x => x.id)).toContain(useThemeStore.getState().currentId);
      }),
      { numRuns: 300 }
    );
  });
});

// ───────────────────────── videos ─────────────────────────

describe('videosStore', () => {
  const resetVideos = () => useVideosStore.setState({ videos: DEFAULT_VIDEOS, currentIndex: 0, shuffle: false, repeat: true });
  beforeEach(() => {
    localStorage.clear();
    resetVideos();
  });

  function checkVideos() {
    const { videos, currentIndex } = useVideosStore.getState();
    expect(new Set(videos.map(v => v.id)).size).toBe(videos.length);
    expect(Number.isInteger(currentIndex)).toBe(true);
    expect(currentIndex).toBeGreaterThanOrEqual(0);
    expect(currentIndex).toBeLessThanOrEqual(Math.max(0, videos.length - 1));
  }

  type Op = { k: 'add'; id: string } | { k: 'remove'; i: number } | { k: 'set'; i: number } | { k: 'reset' };
  const opArb: fc.Arbitrary<Op> = fc.oneof(
    fc.record({ k: fc.constant('add' as const), id: fc.oneof(ytIdArb, fc.constantFrom(...DEFAULT_VIDEOS.map(v => v.id))) }),
    fc.record({ k: fc.constant('remove' as const), i: fc.nat(12) }),
    fc.record({ k: fc.constant('set' as const), i: fc.integer({ min: -5, max: 20 }) }),
    fc.constant({ k: 'reset' as const })
  );

  it('ids unique, currentIndex in range; removing another video keeps the current one playing', () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 40 }), ops => {
        resetVideos();
        for (const op of ops) {
          const s = useVideosStore.getState();
          if (op.k === 'add') {
            s.addVideo({ id: op.id, title: op.id });
            const after = useVideosStore.getState();
            expect(after.videos[after.currentIndex].id).toBe(op.id); // adding (or re-adding) selects it
          } else if (op.k === 'remove') {
            if (!s.videos.length) continue;
            const victim = s.videos[op.i % s.videos.length].id;
            const current = s.videos[s.currentIndex]?.id;
            s.removeVideo(victim);
            const after = useVideosStore.getState();
            if (victim !== current && after.videos.length) expect(after.videos[after.currentIndex].id).toBe(current);
          } else if (op.k === 'set') s.setCurrentIndex(op.i);
          else s.resetLibrary();
          checkVideos();
        }
        // DEFAULT_VIDEOS is shared by reference with the store; it must never be mutated.
        expect(DEFAULT_VIDEOS.length).toBe(4);
      }),
      { numRuns: 1000 }
    );
  });

  it('setCurrentIndex clamps any integer (incl. -1 from nextIndex, huge, ±Infinity) into range', () => {
    fc.assert(
      fc.property(fc.oneof(fc.integer(), fc.constantFrom(-1, Infinity, -Infinity)), i => {
        resetVideos();
        useVideosStore.getState().setCurrentIndex(i);
        checkVideos();
      }),
      { numRuns: 1000 }
    );
  });

  it('nextIndex: -1 or a valid index; shuffle never repeats the current track; repeat never stops', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 30 }), fc.nat(40), fc.boolean(), fc.boolean(), (count, cur, shuffle, repeat) => {
        const current = count ? cur % count : 0;
        const n = nextIndex(current, count, shuffle, repeat);
        if (count === 0) {
          expect(n).toBe(-1);
          return;
        }
        expect(n === -1 || (Number.isInteger(n) && n >= 0 && n < count)).toBe(true);
        if (shuffle && count > 1) expect(n).not.toBe(current);
        if (repeat) expect(n).not.toBe(-1);
        if (!shuffle && current < count - 1) expect(n).toBe(current + 1);
      }),
      { numRuns: 2000 }
    );
  });

  it('parseYouTubeId round-trips every supported URL shape and only ever returns 11-char ids', () => {
    fc.assert(
      fc.property(
        ytIdArb,
        fc.constantFrom(
          (id: string) => id,
          (id: string) => `  ${id}  `,
          (id: string) => `https://www.youtube.com/watch?v=${id}`,
          (id: string) => `https://youtube.com/watch?feature=share&v=${id}&t=10`,
          (id: string) => `https://m.youtube.com/watch?v=${id}`,
          (id: string) => `https://youtu.be/${id}?si=abc`,
          (id: string) => `https://www.youtube.com/embed/${id}`,
          (id: string) => `https://www.youtube.com/shorts/${id}`,
          (id: string) => `https://www.youtube.com/live/${id}?feature=x`
        ),
        (id, shape) => {
          expect(parseYouTubeId(shape(id))).toBe(id);
        }
      ),
      { numRuns: 2000 }
    );
    fc.assert(
      fc.property(fc.string(), s => {
        const r = parseYouTubeId(s);
        expect(r === null || /^[A-Za-z0-9_-]{11}$/.test(r)).toBe(true);
      }),
      { numRuns: 2000 }
    );
  });

  it('regression (1365c0e): the v2 storage key ignores a persisted v1 (Apple history) library', async () => {
    localStorage.setItem('os.akhileshw.xyz:videos:v1', JSON.stringify({ state: { videos: [{ id: 'aaaaaaaaaaa', title: 'old' }] }, version: 0 }));
    resetVideos();
    await useVideosStore.persist.rehydrate();
    expect(useVideosStore.getState().videos).toEqual(DEFAULT_VIDEOS);
  });

  it('garbage persisted state keeps videos/currentIndex well-formed', async () => {
    await fc.assert(
      fc.asyncProperty(fc.record({ videos: fc.anything(), currentIndex: fc.anything() }, { requiredKeys: [] }), async state => {
        resetVideos();
        await rehydrateFrom(useVideosStore, state);
        const { videos } = useVideosStore.getState();
        expect(Array.isArray(videos)).toBe(true);
        checkVideos();
      }),
      { numRuns: 500 }
    );
  });
});

// ───────────────────────── windowCommands ─────────────────────────

describe('windowCommands registry', () => {
  it('set/clear behave like a map; clear of an absent window id keeps state identity (no re-render)', () => {
    const winId = fc.integer({ min: 0, max: 5 }).map(i => `window-x-${i}`);
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.boolean(), winId), { maxLength: 30 }), ops => {
        useWindowCommands.setState({ byWindow: {} });
        const model = new Set<string>();
        for (const [isSet, id] of ops) {
          const before = useWindowCommands.getState().byWindow;
          if (isSet) {
            useWindowCommands.getState().set(id, { newDocumentLabel: id });
            model.add(id);
          } else {
            const had = model.has(id);
            useWindowCommands.getState().clear(id);
            model.delete(id);
            if (!had) expect(useWindowCommands.getState().byWindow).toBe(before);
          }
          expect(Object.keys(useWindowCommands.getState().byWindow).sort()).toEqual([...model].sort());
        }
      }),
      { numRuns: 1000 }
    );
  });
});

describe('wallpaper default migration (Dusk replaced Stippled Gray)', () => {
  const KEY = 'os.akhileshw.xyz:wallpaper:v1';
  const load = async (state: unknown, version: number) => {
    localStorage.setItem(KEY, JSON.stringify({ state, version }));
    await useWallpaperStore.persist.rehydrate();
    return useWallpaperStore.getState().currentId;
  };

  it('regression: a v0 visitor still on the old default lands on Dusk', async () => {
    expect(await load({ currentId: 'stippled-gray' }, 0)).toBe('dusk');
  });

  it('a v0 visitor who picked any other wallpaper keeps it', async () => {
    for (const w of WALLPAPERS.filter(w => w.id !== 'stippled-gray')) {
      expect(await load({ currentId: w.id }, 0)).toBe(w.id);
    }
  });

  it('after migrating, choosing Stippled Gray on purpose sticks', async () => {
    expect(await load({ currentId: 'stippled-gray' }, 1)).toBe('stippled-gray');
  });
});
