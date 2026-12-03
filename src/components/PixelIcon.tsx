import type { CSSProperties, ReactNode } from 'react';
import { ICON_PALETTE, LARGE_ICONS } from './icons32';

interface PixelIconProps {
  name: string;
  size?: number;
  style?: CSSProperties;
  /** Mac OS selection look: the large color icon darkens, the small 1-bit one inverts. */
  selected?: boolean;
}

// Each glyph is a comma-separated list of 16x16-grid rects: "x y w h [fill]" (fill defaults to #000).
const GLYPHS: Record<string, string> = {
  finder: '2 2 12 11,3 3 10 9 #ddd,4 4 8 5,5 5 6 3 #fff,6 6 1 1,9 6 1 1,7 7 2 1,6 10 4 1,3 13 3 1,10 13 3 1',
  terminal: '1 3 14 9,2 4 12 7 #fff,3 5 2 1,4 6 2 1,3 7 2 1,6 9 3 1,4 13 8 1,6 14 4 1',
  about: '3 2 9 12 #fff,3 2 9 1,3 13 9 1,3 2 1 12,11 2 1 12,5 4 5 1,5 6 4 1,5 8 5 1,5 10 3 1',
  music: '10 2 1 9,11 3 2 2,12 5 1 2,6 10 5 3,5 11 1 2,11 9 1 1',
  github: '2 3 5 1,2 4 12 1,2 4 1 9,13 4 1 9,2 13 12 1,3 5 10 8 #fff,5 7 2 1,5 8 1 2,5 10 2 1,9 7 2 1,10 8 1 2,9 10 2 1',
  folder: '2 4 5 1,2 5 12 1,2 5 1 8,13 5 1 8,2 13 12 1,3 6 10 7 #fff',
  'folder-music': '2 4 5 1,2 5 12 1,2 5 1 8,13 5 1 8,2 13 12 1,3 6 10 7 #fff,10 7 1 4,11 7 1 2,6 10 3 2,9 10 1 1',
  'folder-docs': '2 4 5 1,2 5 12 1,2 5 1 8,13 5 1 8,2 13 12 1,3 6 10 7 #fff,5 8 6 1,5 10 5 1,5 12 4 1',
  'folder-projects': '2 4 5 1,2 5 12 1,2 5 1 8,13 5 1 8,2 13 12 1,3 6 10 7 #fff,9 7 3 1,11 8 1 1,9 8 1 2,8 9 1 1,7 10 1 1,6 11 1 1,5 12 1 1',
  'folder-desktop': '2 4 5 1,2 5 12 1,2 5 1 8,13 5 1 8,2 13 12 1,3 6 10 7 #fff,5 8 6 4,6 9 4 2 #fff,7 12 2 1',
  audio: '3 2 9 12 #fff,3 2 9 1,3 13 9 1,3 2 1 12,11 2 1 12,9 2 3 1,9 3 1 2,9 5 3 1,8 6 1 5,9 6 1 2,5 10 3 2',
  books: '1 4 5 10,2 5 3 9 #fff,3 7 1 3,5 2 5 12,6 3 3 11 #fff,6 5 3 1,6 11 3 1,9 6 4 8,10 7 2 7 #fff,12 3 4 11,13 4 2 10 #fff,13 5 2 1,0 14 16 1',
  photobooth: '5 2 6 1 #fff,3 3 10 2 #fff,2 5 12 4 #fff,3 9 10 2 #fff,5 11 6 1 #fff,5 1 6 1,3 2 2 1,11 2 2 1,2 3 1 2,13 3 1 2,1 5 1 4,14 5 1 4,2 9 1 2,13 9 1 2,3 11 2 1,11 11 2 1,5 12 6 1,6 4 4 1,5 5 6 4,6 9 4 1,7 5 2 1 #fff,6 6 1 2 #fff,9 6 1 2 #fff,7 8 2 1 #fff,11 3 1 1,7 13 2 1,4 14 8 1,3 15 10 1',
  document: '3 2 9 12 #fff,3 2 9 1,3 13 9 1,3 2 1 12,11 2 1 12,9 2 3 1,9 3 1 2,9 5 3 1,5 7 5 1,5 9 4 1,5 11 5 1',
  trash: '4 3 8 1,3 4 10 1,4 5 8 9,5 6 6 7 #fff,6 7 1 5,8 7 1 5,10 7 1 5',
  macHD: '1 4 14 8,2 5 12 6 #ddd,3 6 2 2,6 6 2 2 #fff,3 6 2 2,11 9 2 1',
  controls: '1 2 14 12,2 3 12 10 #fff,2 3 12 2,3 7 6 1,10 7 2 1,3 9 4 1,8 9 2 1,3 11 5 1,11 11 1 1',
  launcher: '1 1 14 14,2 2 12 12 #ddd,3 3 3 3,4 4 1 1 #fff,7 3 3 3,8 4 1 1 #fff,11 3 2 3,3 7 3 3,7 7 3 3,8 8 1 1 #fff,11 7 2 3,3 11 3 2,7 11 3 2,11 11 2 2',
  calculator: '2 1 12 14,3 2 10 12 #ddd,4 3 8 3,5 4 6 1 #c7d3b7,4 7 2 1,7 7 2 1,10 7 2 1,4 9 2 1,7 9 2 1,10 9 2 1,4 11 2 1,7 11 2 1,10 11 2 1,4 13 5 1,10 13 2 1',
  speaker: '2 6 3 4,5 5 1 6,6 4 1 8,7 3 1 10,9 6 1 4,11 4 1 8,13 2 1 12',
  browser: '1 2 14 12,2 3 12 10 #fff,2 3 12 2,6 6 4 1,5 7 6 1,5 9 6 1,6 10 4 1,7 6 2 5,5 8 6 1',
  sticky: '2 2 12 12,3 3 10 10 #fff8a8,10 10 3 3 #eedf60,10 10 1 3,10 10 3 1,4 5 6 1,4 7 5 1,4 9 4 1',
  video: '4 1 1 3,10 1 1 3,5 2 1 1,9 2 1 1,6 3 3 1,1 4 14 10,2 5 9 8 #9fdc9f,5 7 1 4,6 8 1 2,7 9 1 1,12 5 2 2 #dddddd,12 8 2 2 #dddddd,12 11 2 1 #dddddd',
};

const ICONS: Record<string, ReactNode> = Object.fromEntries(
  Object.entries(GLYPHS).map(([name, spec]) => [
    name,
    <g fill="currentColor">
      {spec.split(',').map((r, i) => {
        const [x, y, width, height, fill = '#000'] = r.split(' ');
        return <rect key={i} x={x} y={y} width={width} height={height} fill={fill} />;
      })}
    </g>,
  ]),
);

// Large icons are 32x32 rows of palette keys; runs of one color become one rect.
const LARGE: Record<string, ReactNode> = Object.fromEntries(
  Object.entries(LARGE_ICONS).map(([name, rows]) => {
    const rects: ReactNode[] = [];
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; ) {
        const c = row[x];
        let w = 1;
        while (row[x + w] === c) w++;
        const fill = ICON_PALETTE[c];
        if (fill) rects.push(<rect key={`${x}-${y}`} x={x} y={y} width={w} height={1} fill={fill} />);
        x += w;
      }
    });
    return [name, rects];
  }),
);

/**
 * Like classic Mac OS, each icon has a 16x16 1-bit small version and a 32x32
 * color large version; the large one is used whenever it's drawn above 20px.
 */
export default function PixelIcon({ name, size = 32, style, selected }: PixelIconProps) {
  const large = size > 20 ? LARGE[name] : undefined;
  const selectedFilter = selected ? { filter: large ? 'brightness(0.5)' : 'invert(1)' } : undefined;
  if (large) {
    return (
      <svg
        viewBox="0 0 32 32"
        width={size}
        height={size}
        shapeRendering="crispEdges"
        style={{ imageRendering: 'pixelated', ...selectedFilter, ...style }}
        aria-hidden="true"
      >
        {large}
      </svg>
    );
  }
  const glyph = ICONS[name] ?? ICONS.document;
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      shapeRendering="crispEdges"
      style={{ imageRendering: 'pixelated', ...selectedFilter, ...style }}
      aria-hidden="true"
    >
      {glyph}
    </svg>
  );
}
