// Pure page math for the Books reader. A reading position is stored as
// (chapter, fraction-through-chapter) so it survives font-size changes and
// window resizes; pages only exist for the current layout.

export interface BookPosition {
  chapter: number;
  /** 0 = chapter start, 1 = its last page. */
  fraction: number;
}

const EPS = 1e-9;

function finite(n: number, fallback: number): number {
  return Number.isFinite(n) ? n : fallback;
}

/** Far beyond any real chapter; keeps page ↔ fraction arithmetic exact. */
export const MAX_PAGES = 100_000;

/** A laid-out chapter always has at least one page. */
export function clampPageCount(count: number): number {
  return Math.min(MAX_PAGES, Math.max(1, Math.floor(finite(count, 1))));
}

/** Pages shown side by side: a two-page spread when there's room for one. */
export function pagesPerView(width: number): 1 | 2 {
  return finite(width, 0) >= 560 ? 2 : 1;
}

export function clampFraction(f: number): number {
  return Math.min(1, Math.max(0, finite(f, 0)));
}

export function clampChapter(chapter: number, chapterCount: number): number {
  const max = Math.max(0, Math.floor(finite(chapterCount, 1)) - 1);
  return Math.min(max, Math.max(0, Math.floor(finite(chapter, 0))));
}

/** Snap to the first page of the view (spread) containing `page`. */
export function alignPage(page: number, count: number, perView: number): number {
  const n = clampPageCount(count);
  const per = Math.max(1, Math.floor(finite(perView, 1)));
  const p = Math.min(n - 1, Math.max(0, Math.floor(finite(page, 0))));
  return p - (p % per);
}

export function pageFromFraction(fraction: number, count: number, perView: number): number {
  const n = clampPageCount(count);
  return alignPage(Math.floor(clampFraction(fraction) * n + EPS), n, perView);
}

export function fractionFromPage(page: number, count: number): number {
  const n = clampPageCount(count);
  return Math.min(n - 1, Math.max(0, Math.floor(finite(page, 0)))) / n;
}

/**
 * Turn one view forward (+1) or back (−1). Crossing a chapter edge lands on
 * the next chapter's first page or the previous chapter's last page
 * (fraction 1). Returns null at the very start / end of the book.
 */
export function turnPage(
  pos: BookPosition,
  dir: 1 | -1,
  count: number,
  perView: number,
  chapterCount: number,
): BookPosition | null {
  const n = clampPageCount(count);
  const per = Math.max(1, Math.floor(finite(perView, 1)));
  const chapter = clampChapter(pos.chapter, chapterCount);
  const page = pageFromFraction(pos.fraction, n, per);
  const next = page + dir * per;
  if (next >= 0 && next < n) return { chapter, fraction: fractionFromPage(next, n) };
  const target = chapter + dir;
  if (target < 0 || target >= Math.max(1, Math.floor(finite(chapterCount, 1)))) return null;
  return { chapter: target, fraction: dir > 0 ? 0 : 1 };
}

/**
 * Whole-book progress in [0, 1] for the view starting at `page`, measured at
 * the end of what's on screen, so the last spread of the book reads 100%.
 */
export function bookProgress(
  chapter: number,
  page: number,
  count: number,
  perView: number,
  weights: readonly number[],
): number {
  if (weights.length === 0) return 0;
  const w = weights.map(x => Math.max(0, finite(x, 0)));
  const total = w.reduce((a, b) => a + b, 0);
  if (total <= 0) return 0;
  const c = clampChapter(chapter, w.length);
  const n = clampPageCount(count);
  const per = Math.max(1, Math.floor(finite(perView, 1)));
  const end = Math.min(1, (alignPage(page, n, per) + per) / n);
  let before = 0;
  for (let i = 0; i < c; i++) before += w[i];
  return Math.min(1, Math.max(0, (before + end * w[c]) / total));
}

/** "Page 3 of 9" or "Pages 3–4 of 9" for a spread. */
export function pageLabel(page: number, count: number, perView: number): string {
  const n = clampPageCount(count);
  const first = alignPage(page, n, perView) + 1;
  const last = Math.min(n, first + Math.max(1, Math.floor(finite(perView, 1))) - 1);
  return last > first ? `Pages ${first}–${last} of ${n}` : `Page ${first} of ${n}`;
}

/** Progress at a stored position, before its chapter has been laid out. */
export function positionProgress(pos: BookPosition, weights: readonly number[]): number {
  const w = weights.map(x => Math.max(0, finite(x, 0)));
  const total = w.reduce((a, b) => a + b, 0);
  if (total <= 0) return 0;
  const c = clampChapter(pos.chapter, w.length);
  let before = 0;
  for (let i = 0; i < c; i++) before += w[i];
  return Math.min(1, Math.max(0, (before + clampFraction(pos.fraction) * w[c]) / total));
}
