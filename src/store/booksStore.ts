import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { CLASSICS, findClassic } from '../lib/books';
import { clampFraction } from '../lib/bookPaging';
import { hasOwn, isRecord, sanitizedMerge } from '../lib/safe';

export interface SavedPosition {
  chapter: number;
  fraction: number;
  /** Whole-book progress 0–1, cached so the shelf can show it without loading the text. */
  progress: number;
}

export const FONT_SIZES = [13, 14, 15, 16, 18, 20, 22, 24] as const;
export const DEFAULT_FONT_SIZE = 16;

interface BooksStore {
  /** Slug of the book open in the reader; null shows the shelf. */
  openSlug: string | null;
  positions: Record<string, SavedPosition>;
  fontSize: number;
  open: (slug: string) => void;
  close: () => void;
  setPosition: (slug: string, pos: SavedPosition) => void;
  stepFontSize: (dir: 1 | -1) => void;
}

function sanitizePosition(v: unknown): SavedPosition | null {
  if (!isRecord(v)) return null;
  const { chapter, fraction, progress } = v;
  if (typeof chapter !== 'number' || !Number.isInteger(chapter) || chapter < 0) return null;
  if (typeof fraction !== 'number' || !Number.isFinite(fraction)) return null;
  const p = typeof progress === 'number' && Number.isFinite(progress) ? progress : 0;
  return { chapter, fraction: clampFraction(fraction), progress: Math.min(1, Math.max(0, p)) };
}

function nearestFontSize(n: number): number {
  return FONT_SIZES.reduce((best, s) => (Math.abs(s - n) < Math.abs(best - n) ? s : best), DEFAULT_FONT_SIZE);
}

export function getSavedPosition(positions: Record<string, SavedPosition>, slug: string): SavedPosition | undefined {
  return hasOwn(positions, slug) ? positions[slug] : undefined;
}

export const useBooksStore = create<BooksStore>()(
  persist(
    set => ({
      openSlug: null,
      positions: {},
      fontSize: DEFAULT_FONT_SIZE,
      open: slug => {
        if (findClassic(slug)) set({ openSlug: slug });
      },
      close: () => set({ openSlug: null }),
      setPosition: (slug, pos) => {
        if (!findClassic(slug)) return;
        const clean = sanitizePosition(pos);
        if (clean) set(s => ({ positions: { ...s.positions, [slug]: clean } }));
      },
      stepFontSize: dir =>
        set(s => {
          const i = FONT_SIZES.indexOf(nearestFontSize(s.fontSize) as (typeof FONT_SIZES)[number]);
          return { fontSize: FONT_SIZES[Math.min(FONT_SIZES.length - 1, Math.max(0, i + dir))] };
        }),
    }),
    {
      name: 'os.akhileshw.xyz:books:v1',
      partialize: s => ({ openSlug: s.openSlug, positions: s.positions, fontSize: s.fontSize }),
      merge: sanitizedMerge<BooksStore>(p => {
        const positions: Record<string, SavedPosition> = {};
        if (isRecord(p.positions)) {
          for (const { slug } of CLASSICS) {
            const pos = hasOwn(p.positions, slug) ? sanitizePosition(p.positions[slug]) : null;
            if (pos) positions[slug] = pos;
          }
        }
        return {
          openSlug: findClassic(p.openSlug)?.slug ?? null,
          positions,
          fontSize: typeof p.fontSize === 'number' && Number.isFinite(p.fontSize) ? nearestFontSize(p.fontSize) : DEFAULT_FONT_SIZE,
        };
      }),
    },
  ),
);
