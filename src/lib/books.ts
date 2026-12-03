import { isRecord } from './safe';

/** A book the site owner recommends; opens externally. */
export interface BookPick {
  title: string;
  author: string;
  year?: number;
  note: string;
  url?: string;
}

/** Filled in by the site owner. The shelf hides this section while it's empty. */
export const PICKS: BookPick[] = [];

/** A public-domain book that reads in-app from public/books/<slug>.json. */
export interface Classic {
  slug: string;
  title: string;
  author: string;
  year: number;
  translator?: string;
  gutenbergId: number;
}

// Must match BOOKS in scripts/build-books.mjs (tests/books.test.ts checks).
export const CLASSICS: Classic[] = [
  { slug: 'meditations', title: 'Meditations', author: 'Marcus Aurelius', year: 180, translator: 'George Long', gutenbergId: 15877 },
];

export function findClassic(slug: unknown): Classic | undefined {
  return typeof slug === 'string' ? CLASSICS.find(c => c.slug === slug) : undefined;
}

export interface BookChapter {
  title: string;
  paragraphs: string[];
}

export interface BookText {
  slug: string;
  title: string;
  author: string;
  year: number;
  chapters: BookChapter[];
}

/** Validate a fetched book file. Returns null for anything that isn't a readable book. */
export function parseBookText(json: unknown): BookText | null {
  if (!isRecord(json)) return null;
  const { slug, title, author, year, chapters } = json;
  if (typeof slug !== 'string' || typeof title !== 'string' || typeof author !== 'string') return null;
  if (typeof year !== 'number' || !Array.isArray(chapters)) return null;
  const out: BookChapter[] = [];
  for (const c of chapters) {
    if (!isRecord(c) || typeof c.title !== 'string' || !Array.isArray(c.paragraphs)) return null;
    const paragraphs = c.paragraphs.filter((p): p is string => typeof p === 'string');
    if (paragraphs.length === 0) return null;
    out.push({ title: c.title, paragraphs });
  }
  if (out.length === 0) return null;
  return { slug, title, author, year, chapters: out };
}

/** Relative size of each chapter (characters), used to turn a position into whole-book progress. */
export function chapterWeights(book: BookText): number[] {
  return book.chapters.map(c => c.paragraphs.reduce((n, p) => n + p.length, 0) + c.title.length);
}

// ───────────────────────── covers ─────────────────────────

export interface CoverColor {
  /** Cloth on the front board. */
  cloth: string;
  /** Darker strip where the boards wrap the spine. */
  spine: string;
  /** Stamped title / rule color. */
  ink: string;
}

/** Bookcloth colors a 1990s shelf of old hardbacks would plausibly show. */
export const COVER_PALETTE: readonly CoverColor[] = [
  { cloth: '#7a2222', spine: '#4e1414', ink: '#f0dca0' }, // oxblood
  { cloth: '#243a6b', spine: '#152446', ink: '#f0dca0' }, // navy
  { cloth: '#2f5a33', spine: '#1c3a20', ink: '#f0dca0' }, // forest
  { cloth: '#b8892b', spine: '#7d5c18', ink: '#1e1408' }, // ochre
  { cloth: '#2f6166', spine: '#1c3f43', ink: '#f0dca0' }, // teal
  { cloth: '#5a2e5c', spine: '#3a1c3c', ink: '#f0dca0' }, // plum
  { cloth: '#a8794c', spine: '#74522f', ink: '#1e1408' }, // tan
  { cloth: '#3c3c44', spine: '#222228', ink: '#e8e8e8' }, // charcoal
];

/** FNV-1a: small, stable across runs and platforms. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function coverColor(title: string): CoverColor {
  return COVER_PALETTE[hashString(title) % COVER_PALETTE.length];
}
