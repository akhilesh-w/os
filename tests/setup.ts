import { afterEach, vi } from 'vitest';

// In-memory Storage so zustand `persist` and the VFS/lyrics caches work in
// plain Node without pulling in jsdom. Installed before any store module is
// imported (setupFiles run first), so stores hydrate from this.
export class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

const storage = new MemoryStorage();
Object.defineProperty(globalThis, 'localStorage', {
  value: storage,
  configurable: true,
  writable: true,
});

// Minimal `window`: openWindow() calls window.open for external-URL apps and
// the persist rehydrate clamps against innerWidth/innerHeight. No AudioContext,
// so lib/sounds.ts bails out silently.
Object.defineProperty(globalThis, 'window', {
  value: { open: vi.fn(), innerWidth: 1280, innerHeight: 800, localStorage: storage },
  configurable: true,
  writable: true,
});

// Some counterexamples (e.g. `touch __proto__` in the Terminal) write onto
// Object.prototype. Undo that after every test so one known bug can't
// cascade into unrelated failures (esbuild's __export helper uses for...in
// and chokes on an inherited enumerable `mtime`).
const PRISTINE: Array<[object, Set<string | symbol>]> = [Object.prototype, Object, Function.prototype].map(
  o => [o, new Set(Reflect.ownKeys(o))]
);
afterEach(() => {
  for (const [o, keys] of PRISTINE) {
    for (const k of Reflect.ownKeys(o)) if (!keys.has(k)) delete (o as Record<string | symbol, unknown>)[k];
  }
});
