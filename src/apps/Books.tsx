import { useEffect, useMemo, useState } from 'react';
import { useWindowId } from '../components/Window';
import { useWindowCommands } from '../lib/windowCommands';
import { getSavedPosition, useBooksStore } from '../store/booksStore';
import { CLASSICS, PICKS, findClassic, type BookPick } from '../lib/books';
import { playClick } from '../lib/sounds';
import { useActiveWindowKeys } from './books/useActiveWindowKeys';
import Reader from './books/Reader';
import PickInfo from './books/PickInfo';
import Shelf, { type ShelfItem } from './books/Shelf';

export default function Books() {
  const openSlug = useBooksStore(s => s.openSlug);
  const classic = findClassic(openSlug);
  return classic ? <Reader classic={classic} /> : <Bookshelf />;
}

function Bookshelf() {
  const windowId = useWindowId();
  const open = useBooksStore(s => s.open);
  const positions = useBooksStore(s => s.positions);
  const [selected, setSelected] = useState<string | null>(null);
  const [info, setInfo] = useState<BookPick | null>(null);

  const items = useMemo<ShelfItem[]>(
    () => [
      ...PICKS.map((p, i): ShelfItem => ({ key: `pick-${i}`, kind: 'pick', pick: p })),
      ...CLASSICS.map((c): ShelfItem => ({ key: c.slug, kind: 'classic', classic: c })),
    ],
    [],
  );

  const activate = (item: ShelfItem) => {
    playClick();
    setSelected(item.key);
    if (item.kind === 'pick') setInfo(item.pick);
    else open(item.classic.slug);
  };

  useActiveWindowKeys(e => {
    if (info) {
      if (e.key === 'Escape') setInfo(null);
      else if (e.key === 'Enter' && info.url) openPick(info);
      else return;
      e.preventDefault();
      return;
    }
    const idx = items.findIndex(it => it.key === selected);
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      setSelected(items[Math.min(items.length - 1, idx + 1)]?.key ?? null);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      setSelected(items[Math.max(0, idx < 0 ? 0 : idx - 1)]?.key ?? null);
    } else if (e.key === 'Enter' && idx >= 0) {
      activate(items[idx]);
    } else return;
    e.preventDefault();
  });

  useEffect(() => {
    if (!windowId) return;
    useWindowCommands.getState().set(windowId, {
      menus: [
        {
          label: 'Book',
          items: CLASSICS.map(c => ({ type: 'item' as const, label: c.title, onSelect: () => open(c.slug) })),
        },
      ],
    });
    return () => useWindowCommands.getState().clear(windowId);
  }, [windowId, open]);

  const started = CLASSICS.filter(c => getSavedPosition(positions, c.slug)).length;

  return (
    <div className="flex flex-col h-full" style={{ background: 'var(--plat-200)', position: 'relative' }}>
      <Shelf
        items={items}
        positions={positions}
        selected={selected}
        onSelect={setSelected}
        onOpen={activate}
      />
      <div
        className="shrink-0 flex items-center"
        style={{
          padding: '0 20px 0 8px',
          background: 'var(--plat-100)',
          borderTop: '1px solid var(--plat-900)',
          fontFamily: 'var(--font-geneva)',
          fontSize: 11,
          height: 18,
          color: 'var(--plat-700)',
          gap: 8,
        }}
      >
        <span>
          {items.length} book{items.length === 1 ? '' : 's'}
        </span>
        <span style={{ marginLeft: 'auto' }}>{started > 0 ? `${started} in progress` : 'Double-click a book to read'}</span>
      </div>
      {info && <PickInfo pick={info} onClose={() => setInfo(null)} onOpen={() => openPick(info)} />}
    </div>
  );
}

function openPick(pick: BookPick) {
  if (!pick.url) return;
  playClick();
  window.open(pick.url, '_blank', 'noopener,noreferrer');
}
