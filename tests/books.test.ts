/// <reference types="vite/client" />
import { describe, it, expect, beforeEach } from 'vitest';
import fc from 'fast-check';
import {
  CLASSICS,
  COVER_PALETTE,
  PICKS,
  chapterWeights,
  coverColor,
  findClassic,
  hashString,
  parseBookText,
} from '../src/lib/books';
import {
  alignPage,
  bookProgress,
  clampPageCount,
  fractionFromPage,
  pageFromFraction,
  pageLabel,
  pagesPerView,
  positionProgress,
  turnPage,
  type BookPosition,
} from '../src/lib/bookPaging';
import { DEFAULT_FONT_SIZE, FONT_SIZES, getSavedPosition, useBooksStore } from '../src/store/booksStore';
import { PROTO_KEYS } from './helpers/arb';

const BOOK_FILES = import.meta.glob('/public/books/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const SCRIPT = import.meta.glob('/scripts/build-books.mjs', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const countArb = fc.integer({ min: 1, max: 500 });
const perArb = fc.constantFrom(1, 2);
const weightsArb = fc.array(fc.integer({ min: 0, max: 100_000 }), { minLength: 1, maxLength: 20 });
/** Including junk a stale layout or bad storage could produce. */
const anyNumArb = fc.oneof(fc.double(), fc.integer({ min: -10, max: 1000 }), fc.constantFrom(0, 1, -1, NaN, Infinity, -Infinity));

// ───────────────────────── paging math ─────────────────────────

describe('bookPaging', () => {
  it('clampPageCount always yields an integer ≥ 1 (0, NaN, negatives, fractions)', () => {
    fc.assert(
      fc.property(anyNumArb, n => {
        const c = clampPageCount(n);
        expect(Number.isInteger(c)).toBe(true);
        expect(c).toBeGreaterThanOrEqual(1);
      }),
    );
  });

  it('page → fraction → page round-trips to the view start', () => {
    fc.assert(
      fc.property(countArb, perArb, fc.nat(600), (count, per, p) => {
        const page = alignPage(p, count, per);
        expect(pageFromFraction(fractionFromPage(page, count), count, per)).toBe(page);
      }),
    );
  });

  it('pageFromFraction is in range, view-aligned, and monotone in the fraction', () => {
    fc.assert(
      fc.property(anyNumArb, anyNumArb, anyNumArb, perArb, (f1, f2, count, per) => {
        const n = clampPageCount(count);
        for (const f of [f1, f2]) {
          const p = pageFromFraction(f, count, per);
          expect(p).toBeGreaterThanOrEqual(0);
          expect(p).toBeLessThan(n);
          expect(p % per).toBe(0);
        }
        if (Number.isFinite(f1) && Number.isFinite(f2) && f1 <= f2) {
          expect(pageFromFraction(f1, count, per)).toBeLessThanOrEqual(pageFromFraction(f2, count, per));
        }
      }),
    );
  });

  it('fraction 0 is the first page, fraction 1 the last view', () => {
    fc.assert(
      fc.property(countArb, perArb, (count, per) => {
        expect(pageFromFraction(0, count, per)).toBe(0);
        expect(pageFromFraction(1, count, per)).toBe(alignPage(count - 1, count, per));
      }),
    );
  });

  it('turnPage never leaves the book, and stepping forward then back returns to the same view', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 30 }),
        countArb,
        perArb,
        fc.nat(40),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (chapters, count, per, c, f) => {
          const pos: BookPosition = { chapter: Math.min(c, chapters - 1), fraction: f };
          const page = pageFromFraction(f, count, per);
          for (const dir of [1, -1] as const) {
            const next = turnPage(pos, dir, count, per, chapters);
            if (next === null) {
              // Only at the very edges of the book.
              if (dir === 1) expect(pos.chapter === chapters - 1 && page + per >= count).toBe(true);
              else expect(pos.chapter === 0 && page === 0).toBe(true);
              continue;
            }
            expect(next.chapter).toBeGreaterThanOrEqual(0);
            expect(next.chapter).toBeLessThan(chapters);
            expect(next.fraction).toBeGreaterThanOrEqual(0);
            expect(next.fraction).toBeLessThanOrEqual(1);
            expect(Math.abs(next.chapter - pos.chapter)).toBeLessThanOrEqual(1);
            if (next.chapter === pos.chapter) {
              // Same chapter (same layout): undo the step.
              const back = turnPage(next, dir === 1 ? -1 : 1, count, per, chapters)!;
              expect(back.chapter).toBe(pos.chapter);
              expect(pageFromFraction(back.fraction, count, per)).toBe(page);
            } else {
              expect(next.fraction).toBe(dir === 1 ? 0 : 1);
            }
          }
        },
      ),
    );
  });

  it('turnPage tolerates junk positions and counts (stale storage, unmeasured layout)', () => {
    fc.assert(
      fc.property(anyNumArb, anyNumArb, anyNumArb, anyNumArb, perArb, fc.constantFrom(1 as const, -1 as const), (c, f, count, chapters, per, dir) => {
        const next = turnPage({ chapter: c, fraction: f }, dir, count, per, chapters);
        if (next) {
          expect(Number.isInteger(next.chapter)).toBe(true);
          expect(next.chapter).toBeGreaterThanOrEqual(0);
          expect(next.fraction).toBeGreaterThanOrEqual(0);
          expect(next.fraction).toBeLessThanOrEqual(1);
        }
      }),
    );
  });

  it('walking forward from the start visits every view of every chapter, then stops', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 12 }), { minLength: 1, maxLength: 6 }), perArb, (counts, per) => {
        let pos: BookPosition | null = { chapter: 0, fraction: 0 };
        let steps = 0;
        const expected = counts.reduce((n, c) => n + Math.ceil(c / per), 0);
        while (pos) {
          steps++;
          pos = turnPage(pos, 1, counts[pos.chapter], per, counts.length);
          expect(steps).toBeLessThanOrEqual(expected);
        }
        expect(steps).toBe(expected);
      }),
    );
  });

  it('bookProgress stays in [0, 1], reaches 1 on the last view, and is monotone in reading order', () => {
    fc.assert(
      fc.property(weightsArb, fc.array(countArb, { minLength: 20, maxLength: 20 }), perArb, (weights, counts, per) => {
        const total = weights.reduce((a, b) => a + b, 0);
        let last = -1;
        for (let c = 0; c < weights.length; c++) {
          for (let p = 0; p < counts[c]; p += per) {
            const v = bookProgress(c, p, counts[c], per, weights);
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThanOrEqual(1);
            expect(v).toBeGreaterThanOrEqual(last);
            last = v;
          }
        }
        if (total > 0) {
          const lc = weights.length - 1;
          expect(bookProgress(lc, counts[lc] - 1, counts[lc], per, weights)).toBeCloseTo(1, 12);
        }
      }),
    );
  });

  it('positionProgress is monotone in (chapter, fraction) and bounded, even for junk input', () => {
    const posArb = fc.record({ chapter: fc.nat(25), fraction: fc.double({ min: 0, max: 1, noNaN: true }) });
    fc.assert(
      fc.property(weightsArb, posArb, posArb, anyNumArb, anyNumArb, (weights, a, b, jc, jf) => {
        const [lo, hi] =
          a.chapter < b.chapter || (a.chapter === b.chapter && a.fraction <= b.fraction) ? [a, b] : [b, a];
        const clampC = (p: BookPosition) => ({ ...p, chapter: Math.min(p.chapter, weights.length - 1) });
        const l = clampC(lo);
        const h = clampC(hi);
        if (l.chapter < h.chapter || (l.chapter === h.chapter && l.fraction <= h.fraction)) {
          expect(positionProgress(l, weights)).toBeLessThanOrEqual(positionProgress(h, weights) + 1e-12);
        }
        const v = positionProgress({ chapter: jc, fraction: jf }, weights);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }),
    );
  });

  it('pagesPerView: spread from 560px up, single page below', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 4000 }), w => {
        expect(pagesPerView(w)).toBe(w >= 560 ? 2 : 1);
      }),
    );
    expect(pagesPerView(NaN)).toBe(1);
  });

  it('pageLabel numbers stay within the page count', () => {
    fc.assert(
      fc.property(anyNumArb, anyNumArb, perArb, (page, count, per) => {
        const n = clampPageCount(count);
        const nums = pageLabel(page, count, per).match(/\d+/g)!.map(Number);
        expect(nums[nums.length - 1]).toBe(n);
        for (const x of nums) {
          expect(x).toBeGreaterThanOrEqual(1);
          expect(x).toBeLessThanOrEqual(n);
        }
      }),
    );
  });
});

// ───────────────────────── covers ─────────────────────────

describe('cover colors', () => {
  it('hashString is a deterministic uint32', () => {
    fc.assert(
      fc.property(fc.string(), s => {
        const h = hashString(s);
        expect(h).toBe(hashString(s));
        expect(Number.isInteger(h) && h >= 0 && h < 2 ** 32).toBe(true);
      }),
    );
  });

  it('coverColor is deterministic and always from the palette', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 80 }), s => {
        const c = coverColor(s);
        expect(COVER_PALETTE).toContain(c);
        expect(coverColor(s)).toBe(c);
      }),
    );
  });

  it('palette entries are hard 6-digit hex colors', () => {
    for (const c of COVER_PALETTE) for (const v of [c.cloth, c.spine, c.ink]) expect(v).toMatch(/^#[0-9a-f]{6}$/);
  });
});

// ───────────────────────── catalog ─────────────────────────

describe('catalog', () => {
  const fileFor = (slug: string) => BOOK_FILES[`/public/books/${slug}.json`];

  it('slugs are unique and URL-safe; findClassic only resolves real slugs', () => {
    const slugs = CLASSICS.map(c => c.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const s of slugs) {
      expect(s).toMatch(/^[a-z0-9-]+$/);
      expect(findClassic(s)?.slug).toBe(s);
    }
    for (const k of PROTO_KEYS) expect(findClassic(k)).toBeUndefined();
    expect(findClassic(42)).toBeUndefined();
  });

  it('picks start empty-safe: every pick has the required fields and an https url if any', () => {
    for (const p of PICKS) {
      expect(p.title && p.author && p.note).toBeTruthy();
      if (p.url) expect(p.url).toMatch(/^https:\/\//);
    }
  });

  it('every classic has a readable JSON file that matches the catalog', () => {
    expect(Object.keys(BOOK_FILES).sort()).toEqual(CLASSICS.map(c => `/public/books/${c.slug}.json`).sort());
    for (const c of CLASSICS) {
      const book = parseBookText(fileFor(c.slug));
      expect(book, c.slug).not.toBeNull();
      expect(book!.slug).toBe(c.slug);
      expect(book!.title).toBe(c.title);
      expect(book!.author).toBe(c.author);
      expect(book!.year).toBe(c.year);
      expect(book!.chapters.length).toBeGreaterThanOrEqual(1);
      for (const ch of book!.chapters) {
        expect(ch.title.trim()).not.toBe('');
        expect(ch.paragraphs.length).toBeGreaterThan(0);
        for (const p of ch.paragraphs) expect(p.trim()).not.toBe('');
      }
      expect(chapterWeights(book!).every(w => w > 0)).toBe(true);
    }
  });

  it('no distributor boilerplate survives in the book text', () => {
    for (const c of CLASSICS) {
      const text = JSON.stringify(fileFor(c.slug));
      expect(text).not.toMatch(/project gutenberg/i);
      expect(text).not.toMatch(/gutenberg/i);
      expect(text).not.toMatch(/\*\*\* ?(START|END) OF/);
    }
  });

  it('the build script lists the same books as the catalog', () => {
    const script = SCRIPT['/scripts/build-books.mjs'];
    for (const c of CLASSICS) {
      expect(script).toContain(`slug: '${c.slug}'`);
      expect(script).toContain(`id: ${c.gutenbergId},`);
    }
  });

  it('parseBookText rejects malformed files', () => {
    fc.assert(
      fc.property(fc.anything(), junk => {
        const b = parseBookText(junk);
        if (b) expect(b.chapters.length).toBeGreaterThan(0);
      }),
    );
    expect(parseBookText({ slug: 'x', title: 't', author: 'a', year: 1, chapters: [] })).toBeNull();
    expect(parseBookText({ slug: 'x', title: 't', author: 'a', year: 1, chapters: [{ title: 'c', paragraphs: [] }] })).toBeNull();
  });
});

// ───────────────────────── store ─────────────────────────

describe('booksStore', () => {
  const store = useBooksStore;
  beforeEach(() => {
    localStorage.clear();
    store.setState({ openSlug: null, positions: {}, fontSize: DEFAULT_FONT_SIZE });
  });

  async function rehydrateFrom(state: unknown) {
    localStorage.setItem(store.persist.getOptions().name!, JSON.stringify({ state, version: 0 }));
    await store.persist.rehydrate();
  }

  it('open/setPosition ignore unknown slugs (incl. prototype keys)', () => {
    for (const k of [...PROTO_KEYS, 'nope']) {
      store.getState().open(k);
      store.getState().setPosition(k, { chapter: 0, fraction: 0, progress: 0 });
    }
    expect(store.getState().openSlug).toBeNull();
    expect(Object.keys(store.getState().positions)).toEqual([]);
    for (const k of PROTO_KEYS) expect(getSavedPosition(store.getState().positions, k)).toBeUndefined();
  });

  it('font size stays on the allowed ladder', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom(1 as const, -1 as const), { maxLength: 30 }), steps => {
        store.setState({ fontSize: DEFAULT_FONT_SIZE });
        for (const d of steps) {
          store.getState().stepFontSize(d);
          expect(FONT_SIZES).toContain(store.getState().fontSize);
        }
      }),
    );
  });

  it('rehydrate keeps only well-formed state for known books', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(fc.anything(), fc.record({ openSlug: fc.anything(), positions: fc.anything(), fontSize: fc.anything() })),
        async junk => {
          store.setState({ openSlug: null, positions: {}, fontSize: DEFAULT_FONT_SIZE });
          await rehydrateFrom(junk);
          const s = store.getState();
          expect(s.openSlug === null || findClassic(s.openSlug) !== undefined).toBe(true);
          expect(FONT_SIZES).toContain(s.fontSize);
          for (const [slug, pos] of Object.entries(s.positions)) {
            expect(findClassic(slug)).toBeDefined();
            expect(Number.isInteger(pos.chapter) && pos.chapter >= 0).toBe(true);
            expect(pos.fraction >= 0 && pos.fraction <= 1).toBe(true);
            expect(pos.progress >= 0 && pos.progress <= 1).toBe(true);
          }
        },
      ),
      { numRuns: 60 },
    );
  });

  it('rehydrate round-trips a real session', async () => {
    store.getState().open('meditations');
    store.getState().setPosition('meditations', { chapter: 3, fraction: 0.25, progress: 0.2 });
    store.getState().stepFontSize(1);
    const saved = JSON.parse(localStorage.getItem(store.persist.getOptions().name!)!).state;
    store.setState({ openSlug: null, positions: {}, fontSize: DEFAULT_FONT_SIZE });
    await rehydrateFrom(saved);
    const s = store.getState();
    expect(s.openSlug).toBe('meditations');
    expect(getSavedPosition(s.positions, 'meditations')).toEqual({ chapter: 3, fraction: 0.25, progress: 0.2 });
    expect(s.fontSize).toBe(18);
  });
});
