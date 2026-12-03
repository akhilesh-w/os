import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useWindowId } from '../../components/Window';
import { useWindowCommands } from '../../lib/windowCommands';
import { chapterWeights, parseBookText, type BookText, type Classic } from '../../lib/books';
import {
  bookProgress,
  clampChapter,
  pageFromFraction,
  pageLabel,
  pagesPerView,
  positionProgress,
  turnPage,
  type BookPosition,
} from '../../lib/bookPaging';
import { FONT_SIZES, getSavedPosition, useBooksStore } from '../../store/booksStore';
import { playBeep, playClick } from '../../lib/sounds';
import { useActiveWindowKeys } from './useActiveWindowKeys';

// Books are fetched on first open (never bundled) and kept for the session.
const cache = new Map<string, Promise<BookText>>();
function loadBook(slug: string): Promise<BookText> {
  let p = cache.get(slug);
  if (!p) {
    p = fetch(`/books/${slug}.json`)
      .then(r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<unknown>;
      })
      .then(json => {
        const book = parseBookText(json);
        if (!book) throw new Error('Unreadable book file');
        return book;
      });
    p.catch(() => cache.delete(slug));
    cache.set(slug, p);
  }
  return p;
}

type Load = { status: 'loading' } | { status: 'error' } | { status: 'ready'; book: BookText };

export default function Reader({ classic }: { classic: Classic }) {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setLoad({ status: 'loading' });
    loadBook(classic.slug).then(
      book => live && setLoad({ status: 'ready', book }),
      () => live && setLoad({ status: 'error' }),
    );
    return () => {
      live = false;
    };
  }, [classic.slug, attempt]);

  if (load.status === 'ready') return <BookView classic={classic} book={load.book} />;
  return (
    <div className="flex flex-col h-full" style={{ background: 'var(--plat-200)' }}>
      <Toolbar>
        <ShelfButton />
        <Title text={classic.title} />
      </Toolbar>
      <div
        className="flex-1 flex flex-col items-center justify-center"
        style={{ gap: 10, fontFamily: 'var(--font-chicago)', fontSize: 12, color: 'var(--plat-700)' }}
      >
        {load.status === 'loading' ? (
          'Opening…'
        ) : (
          <>
            <span>“{classic.title}” could not be opened.</span>
            <button className="chrome-outset" style={btnStyle} onClick={() => setAttempt(a => a + 1)}>
              Try Again
            </button>
          </>
        )}
      </div>
    </div>
  );
}

const PAD_Y = 22;

function BookView({ classic, book }: { classic: Classic; book: BookText }) {
  const windowId = useWindowId();
  const slug = classic.slug;
  const saved = useBooksStore(s => getSavedPosition(s.positions, slug));
  const setPosition = useBooksStore(s => s.setPosition);
  const close = useBooksStore(s => s.close);
  const fontSize = useBooksStore(s => s.fontSize);
  const stepFontSize = useBooksStore(s => s.stepFontSize);
  const weights = useMemo(() => chapterWeights(book), [book]);
  const chapterCount = book.chapters.length;

  const chapter = clampChapter(saved?.chapter ?? 0, chapterCount);
  const fraction = saved?.fraction ?? 0;

  // ── layout ──
  const pageRef = useRef<HTMLDivElement>(null);
  const flowRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const [fontsEpoch, setFontsEpoch] = useState(0);
  useLayoutEffect(() => {
    const el = pageRef.current;
    if (!el) return;
    const measure = () => setBox(b => (b && b.w === el.clientWidth && b.h === el.clientHeight ? b : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    let live = true;
    document.fonts?.ready.then(() => live && setFontsEpoch(e => e + 1));
    return () => {
      live = false;
    };
  }, []);

  const w = box?.w ?? 0;
  const h = box?.h ?? 0;
  const per = pagesPerView(w);
  const padX = per === 2 ? 32 : w < 420 ? 18 : 26;
  const gap = 2 * padX;
  const innerW = Math.max(40, w - 2 * padX);
  const innerH = Math.max(40, h - 2 * PAD_Y);
  const stride = (innerW + gap) / per;

  const layoutKey = `${slug}|${chapter}|${fontSize}|${w}|${h}|${fontsEpoch}`;
  const [measured, setMeasured] = useState<{ key: string; count: number } | null>(null);
  useLayoutEffect(() => {
    const flow = flowRef.current;
    const end = endRef.current;
    if (!flow || !end || !box) return;
    const x = end.getBoundingClientRect().left - flow.getBoundingClientRect().left;
    setMeasured({ key: layoutKey, count: Math.max(1, Math.floor(x / stride) + 1) });
  }, [layoutKey, box, stride]);
  const ready = measured?.key === layoutKey;
  const count = ready ? measured.count : 1;
  const page = pageFromFraction(fraction, count, per);

  // Keep the shelf's cached progress exact once the chapter is laid out.
  useEffect(() => {
    if (!ready) return;
    const progress = bookProgress(chapter, page, count, per, weights);
    if (!saved || Math.abs(saved.progress - progress) > 1e-4) setPosition(slug, { chapter, fraction, progress });
  }, [ready, chapter, page, count, per, weights, saved, slug, fraction, setPosition]);

  // Hard slide only for a page turn inside the laid-out chapter.
  const prev = useRef({ key: '', page: -1 });
  const animate = ready && prev.current.key === layoutKey && prev.current.page !== page;
  useEffect(() => {
    if (ready) prev.current = { key: layoutKey, page };
  });

  // ── navigation ──
  const goTo = useCallback(
    (pos: BookPosition) => setPosition(slug, { ...pos, progress: positionProgress(pos, weights) }),
    [slug, weights, setPosition],
  );
  const turn = useCallback(
    (dir: 1 | -1) => {
      const next = turnPage({ chapter, fraction }, dir, count, per, chapterCount);
      if (next) goTo(next);
      else playBeep();
    },
    [chapter, fraction, count, per, chapterCount, goTo],
  );
  const jumpChapter = useCallback(
    (c: number) => {
      if (c < 0 || c >= chapterCount) return playBeep();
      goTo({ chapter: c, fraction: 0 });
    },
    [chapterCount, goTo],
  );
  const backToShelf = useCallback(() => {
    playClick();
    close();
  }, [close]);

  useActiveWindowKeys(e => {
    const k = e.key;
    if (k === 'ArrowRight' || k === 'PageDown' || (k === ' ' && !e.shiftKey)) turn(1);
    else if (k === 'ArrowLeft' || k === 'PageUp' || (k === ' ' && e.shiftKey)) turn(-1);
    else if (k === 'Escape') backToShelf();
    else return;
    e.preventDefault();
  });

  const minFont = fontSize <= FONT_SIZES[0];
  const maxFont = fontSize >= FONT_SIZES[FONT_SIZES.length - 1];
  useEffect(() => {
    if (!windowId) return;
    useWindowCommands.getState().set(windowId, {
      menus: [
        {
          label: 'Book',
          items: [
            { type: 'item', label: 'Back to Shelf', onSelect: backToShelf },
            { type: 'separator' },
            { type: 'item', label: 'Next Page', onSelect: () => turn(1) },
            { type: 'item', label: 'Previous Page', onSelect: () => turn(-1) },
            { type: 'item', label: 'Next Chapter', onSelect: () => jumpChapter(chapter + 1), disabled: chapter >= chapterCount - 1 },
            { type: 'item', label: 'Previous Chapter', onSelect: () => jumpChapter(chapter - 1), disabled: chapter <= 0 },
            { type: 'separator' },
            { type: 'item', label: 'Larger Text', onSelect: () => stepFontSize(1), disabled: maxFont },
            { type: 'item', label: 'Smaller Text', onSelect: () => stepFontSize(-1), disabled: minFont },
          ],
        },
      ],
    });
    return () => useWindowCommands.getState().clear(windowId);
  }, [windowId, backToShelf, turn, jumpChapter, chapter, chapterCount, stepFontSize, minFont, maxFont]);

  // ── pointer: outer 20% zones click, touch swipes ──
  const swipe = useRef<{ x: number; y: number; id: number } | null>(null);
  const swipedAt = useRef(0);
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') swipe.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const s = swipe.current;
    swipe.current = null;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dx) > 40 && Math.abs(dx) > 1.5 * Math.abs(dy)) {
      swipedAt.current = Date.now();
      turn(dx < 0 ? 1 : -1);
    }
  };
  const zoneClick = (dir: 1 | -1) => {
    if (Date.now() - swipedAt.current < 400) return;
    turn(dir);
  };

  const ch = book.chapters[chapter];
  const progress = ready ? bookProgress(chapter, page, count, per, weights) : saved?.progress ?? 0;
  const narrow = w > 0 && w < 440;

  return (
    <div className="flex flex-col h-full" style={{ background: 'var(--plat-200)' }}>
      <Toolbar>
        <ShelfButton onClick={backToShelf} />
        <select
          className="chrome-outset"
          value={chapter}
          onChange={e => jumpChapter(Number(e.target.value))}
          aria-label="Chapter"
          style={{
            minWidth: 0,
            flex: narrow ? 1 : '0 1 auto',
            maxWidth: narrow ? undefined : 220,
            height: 18,
            padding: '0 4px',
            background: 'var(--plat-200)',
            fontFamily: 'var(--font-chicago)',
            fontSize: 12,
            color: 'var(--plat-900)',
          }}
        >
          {book.chapters.map((c, i) => (
            <option key={i} value={i}>
              {c.title}
            </option>
          ))}
        </select>
        <div className="flex items-center" style={{ flexShrink: 0 }}>
          <button
            className="chrome-outset"
            style={{ ...sizeBtn, opacity: minFont ? 0.45 : 1 }}
            disabled={minFont}
            onClick={() => stepFontSize(-1)}
            title="Smaller Text"
            aria-label="Smaller text"
          >
            A<span style={{ fontSize: 10 }}>−</span>
          </button>
          <button
            className="chrome-outset"
            style={{ ...sizeBtn, marginLeft: -1, fontSize: 14, opacity: maxFont ? 0.45 : 1 }}
            disabled={maxFont}
            onClick={() => stepFontSize(1)}
            title="Larger Text"
            aria-label="Larger text"
          >
            A<span style={{ fontSize: 10 }}>+</span>
          </button>
        </div>
        {!narrow && <Title text={book.title} />}
      </Toolbar>

      <div className="flex-1 flex" style={{ padding: 6, minHeight: 0 }}>
        <div
          ref={pageRef}
          className="chrome-inset flex-1"
          style={{ position: 'relative', overflow: 'hidden', background: 'var(--plat-white)', touchAction: 'pinch-zoom' }}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={() => (swipe.current = null)}
        >
          {per === 2 && (
            <div
              style={{ position: 'absolute', left: '50%', top: PAD_Y / 2, bottom: PAD_Y / 2, width: 1, background: 'var(--plat-300)' }}
            />
          )}
          {box && (
            <div
              ref={flowRef}
              lang="en"
              style={{
                position: 'absolute',
                left: padX,
                top: PAD_Y,
                width: innerW,
                height: innerH,
                columnCount: per,
                columnGap: gap,
                columnFill: 'auto',
                transform: `translateX(${-page * stride}px)`,
                transition: animate ? 'transform 90ms linear' : 'none',
                fontFamily: "Georgia, 'Times New Roman', serif",
                fontSize,
                lineHeight: 1.5,
                color: 'var(--plat-900)',
                textAlign: 'justify',
                hyphens: 'auto',
                WebkitHyphens: 'auto',
                overflowWrap: 'break-word',
                cursor: 'text',
                userSelect: 'text',
              }}
            >
              <h1
                style={{
                  margin: '0 0 1.2em',
                  fontFamily: 'var(--font-chicago)',
                  fontSize: Math.round(fontSize * 1.15),
                  fontWeight: 'normal',
                  lineHeight: 1.25,
                  textAlign: 'center',
                  breakInside: 'avoid',
                }}
              >
                {ch.title}
              </h1>
              {ch.paragraphs.map((p, i) => (
                <Paragraph key={`${chapter}-${i}`} text={p} first={i === 0}>
                  {i === ch.paragraphs.length - 1 && <span ref={endRef} />}
                </Paragraph>
              ))}
            </div>
          )}
          <PageZone side="left" onClick={() => zoneClick(-1)} />
          <PageZone side="right" onClick={() => zoneClick(1)} />
        </div>
      </div>

      <div
        className="shrink-0 flex items-center"
        style={{
          height: 20,
          // Clear of the window's size box in the corner.
          padding: '0 20px 0 8px',
          gap: 8,
          background: 'var(--plat-100)',
          borderTop: '1px solid var(--plat-900)',
          fontFamily: 'var(--font-geneva)',
          fontSize: 11,
          color: 'var(--plat-700)',
        }}
      >
        <div
          className="chrome-inset flex-1"
          role="progressbar"
          aria-label="Position in book"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          style={{ height: 10, background: 'var(--plat-white)', position: 'relative', minWidth: 40 }}
        >
          <div
            style={{
              position: 'absolute',
              left: 1,
              top: 1,
              bottom: 1,
              width: `calc(${(progress * 100).toFixed(2)}% - 2px)`,
              minWidth: 0,
              background: 'var(--plat-select)',
            }}
          />
        </div>
        <span style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{pageLabel(page, count, per)}</span>
      </div>
    </div>
  );
}

const SEPARATOR = /^(\*\s*){3,}$|^[IVXLC]+\.$/;

/** `_word_` in the source text is italics. */
function inline(text: string): ReactNode[] {
  return text.split(/_([^_\n]+)_/g).map((s, i) => (i % 2 ? <em key={i}>{s}</em> : s));
}

function Paragraph({ text, first, children }: { text: string; first: boolean; children?: ReactNode }) {
  if (SEPARATOR.test(text)) {
    return (
      <p style={{ margin: '0.8em 0', textAlign: 'center', textIndent: 0, breakAfter: 'avoid' }}>
        {text}
        {children}
      </p>
    );
  }
  if (text.includes('\n')) {
    return (
      <p style={{ margin: '0.6em 0 0.6em 1.2em', whiteSpace: 'pre-line', textAlign: 'left', textIndent: 0, breakInside: 'avoid' }}>
        {inline(text)}
        {children}
      </p>
    );
  }
  // Justifying a one- or two-line paragraph just opens rivers.
  return (
    <p style={{ margin: 0, textIndent: first ? 0 : '1.4em', orphans: 2, widows: 2, textAlign: text.length < 90 ? 'left' : undefined }}>
      {inline(text)}
      {children}
    </p>
  );
}

function PageZone({ side, onClick }: { side: 'left' | 'right'; onClick: () => void }) {
  return (
    <div
      aria-hidden="true"
      onClick={onClick}
      style={{ position: 'absolute', top: 0, bottom: 0, [side]: 0, width: '20%', cursor: 'pointer' }}
    />
  );
}

function Toolbar({ children }: { children: ReactNode }) {
  return (
    <div
      className="flex items-center shrink-0 px-2"
      style={{ height: 26, gap: 6, background: 'var(--plat-200)', borderBottom: '1px solid var(--plat-900)' }}
    >
      {children}
    </div>
  );
}

function ShelfButton({ onClick }: { onClick?: () => void }) {
  const close = useBooksStore(s => s.close);
  return (
    <button className="chrome-outset" style={{ ...btnStyle, flexShrink: 0 }} onClick={onClick ?? close} title="Back to the shelf">
      ‹ Shelf
    </button>
  );
}

function Title({ text }: { text: string }) {
  return (
    <span
      style={{
        flex: 1,
        minWidth: 0,
        textAlign: 'right',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        fontFamily: 'var(--font-chicago)',
        fontSize: 12,
        color: 'var(--plat-900)',
      }}
    >
      {text}
    </span>
  );
}

const btnStyle: React.CSSProperties = {
  height: 18,
  padding: '0 8px',
  background: 'var(--plat-200)',
  fontFamily: 'var(--font-chicago)',
  fontSize: 12,
  color: 'var(--plat-900)',
};

const sizeBtn: React.CSSProperties = {
  width: 28,
  height: 18,
  padding: 0,
  background: 'var(--plat-200)',
  fontFamily: "Georgia, 'Times New Roman', serif",
  fontSize: 12,
  color: 'var(--plat-900)',
};
