import { coverColor } from '../../lib/books';

export const COVER_W = 92;
export const COVER_H = 128;

interface BookCoverProps {
  title: string;
  author: string;
  selected?: boolean;
  /** Whole-book progress 0–1 for a started book; shows a ribbon bookmark. */
  progress?: number;
  /** Picks open on another site. */
  external?: boolean;
  scale?: number;
}

/** A generated cloth-bound cover: hashed cloth color, darker spine, stamped title. */
export default function BookCover({ title, author, selected, progress, external, scale = 1 }: BookCoverProps) {
  const { cloth, spine, ink } = coverColor(title);
  const w = Math.round(COVER_W * scale);
  const h = Math.round(COVER_H * scale);
  const long = title.length > 22;
  return (
    <div
      aria-hidden="true"
      style={{
        position: 'relative',
        width: w,
        height: h,
        flexShrink: 0,
        background: cloth,
        border: '1px solid var(--plat-900)',
        boxShadow: '2px 2px 0 var(--plat-shadow)',
        filter: selected ? 'brightness(0.5)' : undefined,
        userSelect: 'none',
      }}
    >
      {/* Spine wrap + the board's hinge groove */}
      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 7, background: spine }} />
      <div style={{ position: 'absolute', left: 7, top: 0, bottom: 0, width: 1, background: 'var(--plat-900)', opacity: 0.45 }} />
      <div style={{ position: 'absolute', left: 9, top: 0, bottom: 0, width: 1, background: 'var(--plat-white)', opacity: 0.18 }} />
      {/* Stamped frame with title and author */}
      <div
        style={{
          position: 'absolute',
          left: 13,
          right: 5,
          top: 6,
          bottom: 6,
          border: `1px solid ${ink}`,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '6px 3px 5px',
          color: ink,
          textAlign: 'center',
          overflow: 'hidden',
        }}
      >
        <span
          style={{
            fontFamily: 'var(--font-chicago)',
            fontSize: Math.round((long ? 10 : 11) * scale),
            lineHeight: 1.15,
            overflowWrap: 'break-word',
            hyphens: 'auto',
            WebkitHyphens: 'auto',
          }}
          lang="en"
        >
          {title}
        </span>
        <span style={{ width: '50%', height: 1, background: ink, flexShrink: 0 }} />
        <span
          style={{
            fontFamily: 'var(--font-geneva)',
            fontSize: Math.round(9 * scale),
            lineHeight: 1.1,
          }}
        >
          {author}
        </span>
      </div>
      {progress !== undefined && <Ribbon ink={ink} progress={progress} />}
      {external && <ExternalMark />}
    </div>
  );
}

/** A bookmark ribbon poking out of the top edge, plus a percent tag on the corner. */
function Ribbon({ ink, progress }: { ink: string; progress: number }) {
  const pct = Math.floor(Math.min(1, Math.max(0, progress)) * 100);
  return (
    <>
      <svg
        width="7"
        height="11"
        viewBox="0 0 7 11"
        shapeRendering="crispEdges"
        style={{ position: 'absolute', right: 12, top: -11, display: 'block' }}
      >
        <rect x="0" y="0" width="7" height="11" fill="var(--plat-900)" />
        <rect x="1" y="3" width="5" height="8" fill={ink} />
        <rect x="1" y="1" width="2" height="2" fill={ink} />
        <rect x="4" y="1" width="2" height="2" fill={ink} />
      </svg>
      <span
        style={{
          position: 'absolute',
          right: -6,
          bottom: -5,
          padding: '0 2px',
          background: 'var(--plat-white)',
          border: '1px solid var(--plat-900)',
          fontFamily: 'var(--font-monaco)',
          fontSize: 13,
          lineHeight: '12px',
          color: 'var(--plat-900)',
        }}
      >
        {pct}%
      </span>
    </>
  );
}

/** "Opens elsewhere" badge: a pixel ↗ in a white tag. */
function ExternalMark() {
  return (
    <svg
      width="11"
      height="11"
      viewBox="0 0 11 11"
      shapeRendering="crispEdges"
      style={{ position: 'absolute', right: -1, top: -1, display: 'block' }}
    >
      <rect x="0" y="0" width="11" height="11" fill="var(--plat-900)" />
      <rect x="1" y="1" width="9" height="9" fill="var(--plat-white)" />
      <rect x="4" y="2" width="5" height="1" fill="var(--plat-900)" />
      <rect x="8" y="2" width="1" height="5" fill="var(--plat-900)" />
      <rect x="7" y="3" width="1" height="1" fill="var(--plat-900)" />
      <rect x="6" y="4" width="1" height="1" fill="var(--plat-900)" />
      <rect x="5" y="5" width="1" height="1" fill="var(--plat-900)" />
      <rect x="4" y="6" width="1" height="1" fill="var(--plat-900)" />
      <rect x="3" y="7" width="1" height="1" fill="var(--plat-900)" />
      <rect x="2" y="8" width="1" height="1" fill="var(--plat-900)" />
    </svg>
  );
}
