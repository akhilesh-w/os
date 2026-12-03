import { useLayoutEffect, useRef, useState } from 'react';
import type { BookPick, Classic } from '../../lib/books';
import { getSavedPosition, type SavedPosition } from '../../store/booksStore';
import BookCover, { COVER_H, COVER_W } from './BookCover';

export type ShelfItem =
  | { key: string; kind: 'pick'; pick: BookPick }
  | { key: string; kind: 'classic'; classic: Classic };

const GAP = 18;
const SIDE = 18;
/** One shelf: headroom + book + ledge + spacing. */
const ROW_H = 16 + COVER_H + 12 + 12;

interface ShelfProps {
  items: ShelfItem[];
  positions: Record<string, SavedPosition>;
  selected: string | null;
  onSelect: (key: string | null) => void;
  onOpen: (item: ShelfItem) => void;
}

export default function Shelf({ items, positions, selected, onSelect, onOpen }: ShelfProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [{ width, height }, setSize] = useState({ width: 600, height: 400 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const perRow = Math.max(1, Math.floor((width - 2 * SIDE + GAP) / (COVER_W + GAP)));

  const picks = items.filter(i => i.kind === 'pick');
  const classics = items.filter(i => i.kind === 'classic');
  const sections: { label: string; items: ShelfItem[] }[] = [
    { label: 'Akhilesh’s Picks', items: picks },
    { label: 'Classics', items: classics },
  ].filter(s => s.items.length > 0);

  // Empty boards below the books, so the window reads as a bookcase.
  const rows = sections.reduce((n, s) => n + Math.ceil(s.items.length / perRow), 0);
  const used = 28 + sections.length * 30 + rows * ROW_H;
  const spare = Math.max(0, Math.floor((height - used) / ROW_H));

  return (
    <div ref={ref} className="flex-1 overflow-auto" style={{ padding: '10px 0 18px' }} onClick={() => onSelect(null)}>
      {sections.map(section => (
        <section key={section.label} style={{ marginBottom: 10 }}>
          <h2
            style={{
              margin: `0 ${SIDE - 6}px 4px`,
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontFamily: 'var(--font-chicago)',
              fontSize: 12,
              fontWeight: 'normal',
              color: 'var(--plat-900)',
            }}
          >
            {section.label}
            <span style={{ flex: 1, height: 1, background: 'var(--plat-500)', boxShadow: '0 1px 0 var(--plat-white)' }} />
          </h2>
          {chunk(section.items, perRow).map((row, r) => (
            <div key={r} style={{ marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: GAP, padding: `16px ${SIDE}px 0`, minHeight: COVER_H + 16 }}>
                {row.map(item => {
                  const title = item.kind === 'pick' ? item.pick.title : item.classic.title;
                  const author = item.kind === 'pick' ? item.pick.author : item.classic.author;
                  const saved = item.kind === 'classic' ? getSavedPosition(positions, item.classic.slug) : undefined;
                  const isSelected = item.key === selected;
                  return (
                    <div
                      key={item.key}
                      role="button"
                      tabIndex={-1}
                      aria-label={`${title} by ${author}${item.kind === 'pick' ? ' (opens a note)' : ''}`}
                      aria-pressed={isSelected}
                      title={`${title} — ${author}`}
                      onClick={e => {
                        e.stopPropagation();
                        onSelect(item.key);
                      }}
                      onDoubleClick={() => onOpen(item)}
                      style={{
                        outline: isSelected ? '2px solid var(--plat-select)' : 'none',
                        outlineOffset: 2,
                      }}
                    >
                      <BookCover
                        title={title}
                        author={author}
                        selected={isSelected}
                        progress={saved?.progress}
                        external={item.kind === 'pick'}
                      />
                    </div>
                  );
                })}
              </div>
              <Ledge />
            </div>
          ))}
        </section>
      ))}
      {Array.from({ length: spare }, (_, i) => (
        <div key={i} style={{ paddingTop: ROW_H - 24, marginBottom: 12 }}>
          <Ledge />
        </div>
      ))}
    </div>
  );
}

/** A platinum shelf board the books stand on: raised top face, dark front lip. */
function Ledge() {
  return (
    <div style={{ margin: `0 ${SIDE - 10}px` }}>
      <div className="chrome-outset" style={{ height: 8, background: 'var(--plat-300)' }} />
      <div style={{ height: 3, margin: '0 2px', background: 'var(--plat-500)', borderBottom: '1px solid var(--plat-900)', borderLeft: '1px solid var(--plat-900)', borderRight: '1px solid var(--plat-900)' }} />
    </div>
  );
}

function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}
