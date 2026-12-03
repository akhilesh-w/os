import type { BookPick } from '../../lib/books';
import BookCover from './BookCover';

/** Mac OS 8 style modal alert box with the owner's note on a picked book. */
export default function PickInfo({ pick, onClose, onOpen }: { pick: BookPick; onClose: () => void; onOpen: () => void }) {
  return (
    <div
      style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12, zIndex: 2 }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={pick.title}
        className="chrome-outset"
        onClick={e => e.stopPropagation()}
        style={{
          width: 'min(380px, 100%)',
          maxHeight: '100%',
          overflow: 'auto',
          background: 'var(--plat-200)',
          boxShadow: 'inset 1px 1px 0 var(--plat-white), inset -1px -1px 0 var(--plat-500), 2px 2px 0 var(--plat-shadow)',
          padding: 14,
          display: 'flex',
          gap: 14,
          fontFamily: 'var(--font-geneva)',
        }}
      >
        <BookCover title={pick.title} author={pick.author} scale={0.72} />
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontFamily: 'var(--font-chicago)', fontSize: 13, color: 'var(--plat-900)' }}>{pick.title}</div>
          <div style={{ fontSize: 11, color: 'var(--plat-700)' }}>
            {pick.author}
            {pick.year !== undefined && ` · ${pick.year}`}
          </div>
          <p style={{ margin: '4px 0 8px', fontSize: 12, lineHeight: 1.4, color: 'var(--plat-900)', whiteSpace: 'pre-line' }}>
            {pick.note}
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 'auto' }}>
            <button className="chrome-outset" onClick={onClose} style={btn}>
              Cancel
            </button>
            {pick.url && (
              <button
                className="chrome-outset"
                onClick={onOpen}
                style={{ ...btn, outline: '2px solid var(--plat-900)', outlineOffset: 1 }}
              >
                Open
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

const btn: React.CSSProperties = {
  minWidth: 64,
  height: 20,
  padding: '0 10px',
  background: 'var(--plat-200)',
  fontFamily: 'var(--font-chicago)',
  fontSize: 12,
  color: 'var(--plat-900)',
};
