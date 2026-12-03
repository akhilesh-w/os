import { describe, it, expect, beforeEach } from 'vitest';
import fc from 'fast-check';
import { useWindowStore } from '../src/store/windowStore';
import { useSoundStore } from '../src/store/soundStore';
import { APPS, APPS_BY_ID } from '../src/apps/registry';
import type { WindowState } from '../src/types';
import { PROTO_KEYS } from './helpers/arb';

const STORAGE_KEY = 'os.akhileshw.xyz:windows:v1';
const DOCK_Z = 9998;
const WINDOW_APP_IDS = APPS.filter(a => !a.externalUrl).map(a => a.id);
const EXTERNAL_APP_IDS = APPS.filter(a => a.externalUrl).map(a => a.id);

function reset() {
  localStorage.clear();
  useSoundStore.setState({ enabled: false });
  useWindowStore.setState({ windows: [], maxZIndex: 10, activeWindowId: null, launchTokens: {} });
}
const S = () => useWindowStore.getState();
const keyOf = (w: WindowState) => `${w.appId}::${String(w.params?.windowKey ?? '∅')}`;
const data = () => {
  const { windows, maxZIndex, activeWindowId, launchTokens } = S();
  return structuredClone({ windows, maxZIndex, activeWindowId, launchTokens });
};

/** The invariants every consumer (Desktop, MenuBar, Dock, AppSwitcher) relies on. */
function checkInvariants() {
  const { windows, activeWindowId, maxZIndex } = S();
  expect(Array.isArray(windows)).toBe(true);
  // ids unique
  expect(new Set(windows.map(w => w.id)).size).toBe(windows.length);
  // z-order: distinct, above the desktop (10), below the Dock (9998) / MenuBar (9999)
  const zs = windows.map(w => w.zIndex);
  expect(new Set(zs).size).toBe(zs.length);
  for (const z of zs) {
    expect(Number.isInteger(z)).toBe(true);
    expect(z).toBeGreaterThan(10);
    expect(z).toBeLessThan(DOCK_Z);
  }
  if (zs.length) expect(maxZIndex).toBeGreaterThanOrEqual(Math.max(...zs));
  // at most one window per (appId, windowKey)
  expect(new Set(windows.map(keyOf)).size).toBe(windows.length);
  // every window belongs to a registered, window-backed app
  for (const w of windows) {
    expect(Object.prototype.hasOwnProperty.call(APPS_BY_ID, w.appId)).toBe(true);
    expect(APPS_BY_ID[w.appId].externalUrl).toBeUndefined();
    for (const n of [w.x, w.y, w.width, w.height]) expect(Number.isFinite(n)).toBe(true);
  }
  // active window: null, or an existing, non-minimized, top-most visible window
  const visible = windows.filter(w => !w.isMinimized);
  if (activeWindowId === null) {
    expect(visible).toEqual([]);
  } else {
    const active = windows.find(w => w.id === activeWindowId);
    expect(active).toBeDefined();
    expect(active!.isMinimized).toBe(false);
    expect(active!.zIndex).toBe(Math.max(...visible.map(w => w.zIndex)));
  }
}

// ───────────────────── model-based command sequences ─────────────────────

type Model = { keys: Set<string>; launches: Record<string, number> };
type Real = Record<string, never>;
const pickId = (i: number) => {
  const ws = S().windows;
  return ws.length ? ws[i % ws.length].id : null;
};

class OpenCmd implements fc.Command<Model, Real> {
  constructor(readonly appId: string, readonly key: string | undefined) {}
  check = () => true;
  run(m: Model) {
    const before = S().windows.length;
    const k = `${this.appId}::${this.key ?? '∅'}`;
    const isWindowApp = WINDOW_APP_IDS.includes(this.appId);
    S().openWindow(this.appId, this.key === undefined ? undefined : { windowKey: this.key });
    if (!isWindowApp) {
      expect(S().windows.length).toBe(before);
    } else if (m.keys.has(k)) {
      expect(S().windows.length).toBe(before); // idempotent: focuses the existing one
      const w = S().windows.find(x => keyOf(x) === k)!;
      expect(S().activeWindowId).toBe(w.id);
      expect(w.isMinimized).toBe(false);
    } else {
      expect(S().windows.length).toBe(before + 1);
      m.keys.add(k);
      m.launches[this.appId] = (m.launches[this.appId] ?? 0) + 1;
    }
    expect(S().launchTokens).toEqual(m.launches);
    checkInvariants();
  }
  toString = () => `open(${this.appId}${this.key ? ', ' + this.key : ''})`;
}

class IdCmd implements fc.Command<Model, Real> {
  constructor(readonly kind: 'close' | 'minimize' | 'maximize' | 'focus' | 'move' | 'title', readonly i: number) {}
  check = (m: Readonly<Model>) => m.keys.size > 0;
  run(m: Model) {
    const id = pickId(this.i)!;
    const w = S().windows.find(x => x.id === id)!;
    const s = S();
    switch (this.kind) {
      case 'close':
        s.closeWindow(id);
        m.keys.delete(keyOf(w));
        expect(S().windows.some(x => x.id === id)).toBe(false);
        break;
      case 'minimize':
        s.minimizeWindow(id);
        break;
      case 'maximize':
        s.maximizeWindow(id);
        break;
      case 'focus':
        s.focusWindow(id);
        expect(S().activeWindowId).toBe(id);
        break;
      case 'move':
        s.updateWindowPosition(id, this.i % 900, (this.i * 7) % 600);
        break;
      case 'title':
        s.setWindowTitle(id, `t${this.i}`);
        break;
    }
    checkInvariants();
  }
  toString = () => `${this.kind}(#${this.i})`;
}

class CloseAllCmd implements fc.Command<Model, Real> {
  constructor(readonly appId: string) {}
  check = () => true;
  run(m: Model) {
    S().closeAllForApp(this.appId);
    for (const k of [...m.keys]) if (k.startsWith(this.appId + '::')) m.keys.delete(k);
    expect(S().windows.some(w => w.appId === this.appId)).toBe(false);
    checkInvariants();
  }
  toString = () => `closeAll(${this.appId})`;
}

const appIdArb = fc.constantFrom(...WINDOW_APP_IDS, ...EXTERNAL_APP_IDS, 'no-such-app');
const cmdArbs = [
  fc.tuple(appIdArb, fc.constantFrom(undefined, 'k1', 'k2')).map(([a, k]) => new OpenCmd(a, k)),
  fc.tuple(fc.constantFrom('close', 'minimize', 'maximize', 'focus', 'move', 'title') as fc.Arbitrary<IdCmd['kind']>, fc.nat(50)).map(
    ([k, i]) => new IdCmd(k, i)
  ),
  fc.constantFrom(...WINDOW_APP_IDS).map(a => new CloseAllCmd(a)),
];

describe('windowStore: model-based invariants (fc.commands)', () => {
  beforeEach(reset);

  it('z-order, active window, idempotent open, launch tokens hold over any action sequence', () => {
    fc.assert(
      fc.property(fc.commands(cmdArbs, { maxCommands: 60 }), cmds => {
        reset();
        fc.modelRun(() => ({ model: { keys: new Set<string>(), launches: {} }, real: {} }), cmds);
      }),
      { numRuns: 500 }
    );
  });
});

// ───────────────────── targeted properties ─────────────────────

describe('windowStore: no-ops and lookups', () => {
  beforeEach(reset);

  it('closeWindow / minimizeWindow / maximizeWindow of an unknown id leave state unchanged', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...WINDOW_APP_IDS), { maxLength: 5 }), fc.string(), (apps, bogus) => {
        reset();
        for (const a of apps) S().openWindow(a);
        fc.pre(!S().windows.some(w => w.id === bogus));
        const before = data();
        S().closeWindow(bogus);
        S().minimizeWindow(bogus);
        S().maximizeWindow(bogus);
        expect(data()).toEqual(before);
      }),
      { numRuns: 1000 }
    );
  });

  it('focusWindow of an unknown/stale id (e.g. closed while ⌥Tab is open) keeps invariants', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...WINDOW_APP_IDS), { maxLength: 4 }), fc.string(), (apps, bogus) => {
        reset();
        for (const a of apps) S().openWindow(a);
        fc.pre(!S().windows.some(w => w.id === bogus));
        S().focusWindow(bogus);
        checkInvariants();
      }),
      { numRuns: 500 }
    );
  });

  it('openWindow of an unregistered app id is a no-op (incl. Object.prototype names)', () => {
    fc.assert(
      fc.property(fc.oneof(fc.constantFrom(...PROTO_KEYS), fc.string().filter(s => !(s in APPS_BY_ID))), id => {
        reset();
        const before = data();
        S().openWindow(id);
        expect(data()).toEqual(before);
      }),
      { numRuns: 500 }
    );
  });

  it('external-URL apps never create a window', () => {
    for (const id of EXTERNAL_APP_IDS) {
      reset();
      S().openWindow(id);
      expect(S().windows).toEqual([]);
    }
  });

  it('regression (767f3e9/39a5057): distinct windowKeys → distinct windows; same key → same window with fresh params', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom('a', 'b', 'c', 'd'), { minLength: 1, maxLength: 12 }), keys => {
        reset();
        for (const k of keys) S().openWindow('text-edit', { windowKey: k, slug: k, n: keys.length });
        expect(S().windows.length).toBe(new Set(keys).size);
        const last = keys[keys.length - 1];
        const active = S().windows.find(w => w.id === S().activeWindowId)!;
        expect(active.params?.windowKey).toBe(last);
        checkInvariants();
      }),
      { numRuns: 1000 }
    );
  });

  it('regression (cee3f66): closing/minimizing the active window promotes the top-most visible one', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...WINDOW_APP_IDS), { minLength: 1, maxLength: 6 }), fc.boolean(), (apps, minimize) => {
        reset();
        for (const a of apps) S().openWindow(a);
        const active = S().activeWindowId!;
        if (minimize) S().minimizeWindow(active);
        else S().closeWindow(active);
        checkInvariants();
      }),
      { numRuns: 1000 }
    );
  });

  it('regression (cee3f66): window ids never collide, even after the id counter restarts (reload)', () => {
    reset();
    S().openWindow('finder');
    S().openWindow('terminal');
    const persisted = new Set(S().windows.map(w => w.id));
    // Simulate a reload: persisted windows stay, fresh windows get new ids.
    S().openWindow('text-edit', { windowKey: 'x' });
    S().openWindow('text-edit', { windowKey: 'y' });
    const fresh = S().windows.filter(w => !persisted.has(w.id));
    expect(fresh.length).toBe(2);
    checkInvariants();
  });
});

// ─────────────── regression: z-index climbing past Dock/MenuBar (uncommitted fix) ───────────────

describe('regression: z-index compaction', () => {
  beforeEach(reset);

  it('any number of focus/open cycles keeps every zIndex below the Dock (9998)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 12000 }), fc.integer({ min: 2, max: 6 }), (n, k) => {
        reset();
        const apps = WINDOW_APP_IDS.slice(0, k);
        for (const a of apps) S().openWindow(a);
        const ids = S().windows.map(w => w.id);
        for (let i = 0; i < n; i++) S().focusWindow(ids[i % ids.length]);
        checkInvariants();
        expect(S().maxZIndex).toBeLessThanOrEqual(5001);
      }),
      { numRuns: 40 }
    );
  });

  it('rehydrate heals an overflowed persisted counter and preserves stacking order', async () => {
    await fc.assert(
      fc.asyncProperty(
        // distinct z, as the live store (before and after the fix) always assigned
        fc.uniqueArray(fc.tuple(fc.constantFrom(...WINDOW_APP_IDS), fc.integer({ min: 11, max: 50000 })), { minLength: 1, maxLength: 8, selector: e => e[1] }),
        async entries => {
          reset();
          const windows: WindowState[] = entries.map(([appId, z], i) => ({
            id: `w${i}`, appId, title: appId, x: 100, y: 100, width: 300, height: 200,
            isMinimized: false, isMaximized: false, zIndex: z, params: { windowKey: `k${i}` },
          }));
          const top = [...windows].sort((a, b) => b.zIndex - a.zIndex)[0];
          localStorage.setItem(STORAGE_KEY, JSON.stringify({
            state: { windows, maxZIndex: Math.max(...entries.map(e => e[1])), activeWindowId: top.id }, version: 0,
          }));
          await useWindowStore.persist.rehydrate();
          checkInvariants();
          const after = new Map(S().windows.map(w => [w.id, w.zIndex]));
          for (const a of windows) for (const b of windows) {
            if (a.zIndex < b.zIndex) expect(after.get(a.id)!).toBeLessThan(after.get(b.id)!);
          }
        }
      ),
      { numRuns: 500 }
    );
  });
});

// ───────────────────── rehydrate robustness ─────────────────────

describe('windowStore: rehydrate', () => {
  beforeEach(reset);

  const windowArb = fc.record({
    id: fc.string({ minLength: 1, maxLength: 4 }),
    appId: fc.constantFrom(...WINDOW_APP_IDS, 'removed-app'),
    title: fc.string(),
    x: fc.integer({ min: -5000, max: 5000 }),
    y: fc.integer({ min: -5000, max: 5000 }),
    width: fc.integer({ min: 100, max: 1000 }),
    height: fc.integer({ min: 100, max: 1000 }),
    isMinimized: fc.boolean(),
    isMaximized: fc.boolean(),
    zIndex: fc.integer({ min: 0, max: 20000 }),
  });

  it('state the live store could have persisted: drops unknown apps, clamps into the viewport, keeps active valid', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc
          .uniqueArray(windowArb, { selector: w => w.zIndex, maxLength: 6 })
          // unique ids and one window per (appId, key), as the live store guarantees
          .map(ws => ws.map((w, i) => ({ ...w, id: `w${i}`, params: { windowKey: `k${i}` } }))),
        async windows => {
          reset();
          // live-store invariant: active = top-most visible window (or null)
          const top = windows.filter(w => !w.isMinimized).sort((a, b) => b.zIndex - a.zIndex)[0];
          localStorage.setItem(STORAGE_KEY, JSON.stringify({
            state: { windows, maxZIndex: 99999, activeWindowId: top?.id ?? null }, version: 0,
          }));
          await useWindowStore.persist.rehydrate();
          for (const w of S().windows) {
            expect(w.x).toBeGreaterThanOrEqual(Math.min(-w.width + 40, 1280 - 40));
            expect(w.x).toBeLessThanOrEqual(1280 - 40);
            expect(w.y).toBeGreaterThanOrEqual(22);
            expect(w.y).toBeLessThanOrEqual(800 - 40);
          }
          checkInvariants();
        }
      ),
      { numRuns: 1000 }
    );
  });

  it('garbage persisted state never leaves the store malformed', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record(
          {
            windows: fc.oneof(fc.anything(), fc.array(fc.record({ appId: fc.constantFrom('finder', ...PROTO_KEYS), zIndex: fc.anything(), x: fc.anything() }, { requiredKeys: ['appId'] }), { maxLength: 3 })),
            maxZIndex: fc.anything(),
            activeWindowId: fc.anything(),
          },
          { requiredKeys: [] }
        ),
        async state => {
          reset();
          localStorage.setItem(STORAGE_KEY, JSON.stringify({ state, version: 0 }));
          await useWindowStore.persist.rehydrate();
          checkInvariants();
        }
      ),
      { numRuns: 1000 }
    );
  });
});
