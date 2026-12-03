/// <reference types="vite/client" />
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import PixelIcon from '../src/components/PixelIcon';
import { APPS, APPS_BY_ID } from '../src/apps/registry';
import { THEMES, getTheme } from '../src/lib/themes';
import { WALLPAPERS } from '../src/store/wallpaperStore';
import { POSTS, getPost } from '../src/lib/posts';
import { PLAYLIST, ALBUM_LIST } from '../src/lib/music';
import { DEFAULT_VIDEOS, parseYouTubeId } from '../src/store/videosStore';
import { activeLineIndex, parseLrc, type LyricLine } from '../src/lib/lyrics';

// Raw source text via Vite's glob (no @types/node needed).
const SOURCES = import.meta.glob('/src/**/*.{ts,tsx,css}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const read = (p: string) => SOURCES['/' + p];
const tsSources = () => Object.entries(SOURCES).filter(([f]) => /\.tsx?$/.test(f));

// PixelIcon falls back to the `document` glyph for unknown names, so an icon
// "exists" iff it renders differently from that fallback.
const iconMarkup = (name: string) => renderToStaticMarkup(createElement(PixelIcon, { name }));
const FALLBACK = iconMarkup('document');
const iconExists = (name: string) => name === 'document' || iconMarkup(name) !== FALLBACK;

const unique = <T,>(xs: T[]) => new Set(xs).size === xs.length;

describe('registry invariants (finite → checked exhaustively)', () => {
  it('app ids unique and APPS_BY_ID is exactly APPS', () => {
    expect(unique(APPS.map(a => a.id))).toBe(true);
    expect(Object.keys(APPS_BY_ID).sort()).toEqual(APPS.map(a => a.id).sort());
  });

  it('every app icon is a real PixelIcon glyph', () => {
    for (const a of APPS) expect([a.id, iconExists(a.icon)]).toEqual([a.id, true]);
  });

  it('window apps have a component and a positive default size; external apps have an https URL and no component', () => {
    for (const a of APPS) {
      if (a.externalUrl) {
        expect(a.externalUrl).toMatch(/^https:\/\//);
        expect(a.component).toBeUndefined();
      } else {
        expect(a.component).toBeDefined();
        expect(a.defaultWidth).toBeGreaterThan(0);
        expect(a.defaultHeight).toBeGreaterThan(0);
      }
    }
  });

  it('every literal icon name used anywhere in src (icon: "...", <PixelIcon name="...">) exists', () => {
    expect(tsSources().length).toBeGreaterThan(20);
    const missing: string[] = [];
    for (const [f, txt] of tsSources()) {
      for (const m of txt.matchAll(/\bicon:\s*'([\w-]+)'|<PixelIcon[^>]*\bname="([\w-]+)"/g)) {
        const name = m[1] ?? m[2];
        if (!iconExists(name)) missing.push(`${f}: ${name}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('every openWindow("<literal>") call targets a registered app', () => {
    const bad: string[] = [];
    for (const [f, txt] of tsSources()) {
      for (const m of txt.matchAll(/\b(?:openWindow|openIE)\(\s*'([\w-]+)'/g)) {
        if (!Object.prototype.hasOwnProperty.call(APPS_BY_ID, m[1])) bad.push(`${f}: ${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe('theme / wallpaper invariants', () => {
  it('theme ids unique; each default wallpaper exists; getTheme consistent', () => {
    expect(unique(THEMES.map(t => t.id))).toBe(true);
    const wp = new Set(WALLPAPERS.map(w => w.id));
    for (const t of THEMES) {
      expect(wp.has(t.defaultWallpaperId)).toBe(true);
      expect(getTheme(t.id)).toBe(t);
      expect(['corner', 'edges', 'bottom']).toContain(t.resizeMode);
    }
  });

  it('wallpaper ids unique', () => {
    expect(unique(WALLPAPERS.map(w => w.id))).toBe(true);
  });

  it("main.tsx's hard-coded VALID_THEME_IDS matches THEMES (duplicated list must not drift)", () => {
    const m = read('src/main.tsx').match(/VALID_THEME_IDS = new Set\(\[([^\]]*)\]\)/);
    expect(m).not.toBeNull();
    const ids = [...m![1].matchAll(/'([^']+)'/g)].map(x => x[1]).sort();
    expect(ids).toEqual(THEMES.map(t => t.id).sort());
  });

  it("index.css styles every non-default theme via [data-theme='<id>']", () => {
    const css = read('src/index.css');
    for (const t of THEMES.filter(t => t.id !== 'platinum')) {
      expect(css.includes(`data-theme="${t.id}"`) || css.includes(`data-theme='${t.id}'`)).toBe(true);
    }
  });
});

describe('content invariants', () => {
  it('post slugs unique; getPost round-trips', () => {
    expect(unique(POSTS.map(p => p.slug))).toBe(true);
    for (const p of POSTS) expect(getPost(p.slug)).toBe(p);
  });

  it('playlist non-empty, srcs unique, every album appears exactly once in ALBUM_LIST', () => {
    expect(PLAYLIST.length).toBeGreaterThan(0);
    expect(unique(PLAYLIST.map(t => t.src))).toBe(true);
    expect(unique(ALBUM_LIST.map(a => a.name))).toBe(true);
    expect(new Set(ALBUM_LIST.map(a => a.name))).toEqual(new Set(PLAYLIST.map(t => t.album)));
  });

  it('default videos: ids unique and valid YouTube ids', () => {
    expect(unique(DEFAULT_VIDEOS.map(v => v.id))).toBe(true);
    for (const v of DEFAULT_VIDEOS) expect(parseYouTubeId(v.id)).toBe(v.id);
  });
});

describe('lyrics: parseLrc / activeLineIndex', () => {
  const lineArb = fc.record({
    m: fc.integer({ min: 0, max: 99 }),
    s: fc.integer({ min: 0, max: 59 }),
    cs: fc.integer({ min: 0, max: 99 }),
    text: fc.string({ unit: fc.constantFrom(...'ab ,'.split('')), maxLength: 8 }),
  });
  const fmt = (l: { m: number; s: number; cs: number; text: string }) =>
    `[${String(l.m).padStart(2, '0')}:${String(l.s).padStart(2, '0')}.${String(l.cs).padStart(2, '0')}] ${l.text}`;
  const t = (l: { m: number; s: number; cs: number }) => l.m * 60 + l.s + l.cs / 100;

  it('parses every timestamped line, sorted by time, with correct times and trimmed text', () => {
    fc.assert(
      fc.property(fc.array(lineArb, { maxLength: 20 }), fc.array(fc.constantFrom('[ar:x]', '', 'junk'), { maxLength: 3 }), (ls, noise) => {
        const parsed = parseLrc([...noise, ...ls.map(fmt)].join('\n'));
        expect(parsed.length).toBe(ls.length);
        for (let i = 1; i < parsed.length; i++) expect(parsed[i].time).toBeGreaterThanOrEqual(parsed[i - 1].time);
        expect(parsed.map(p => p.time).sort((a, b) => a - b)).toEqual(ls.map(t).sort((a, b) => a - b).map(x => expect.closeTo(x, 6)));
        for (const p of parsed) expect(p.text).toBe(p.text.trim());
      }),
      { numRuns: 1000 }
    );
  });

  it('LRC lines with several timestamps ("[00:01.00][00:05.00] chorus") yield one line per timestamp', () => {
    const parsed = parseLrc('[00:01.00][00:05.00] chorus');
    expect(parsed).toEqual([{ time: 1, text: 'chorus' }, { time: 5, text: 'chorus' }]);
  });

  it('activeLineIndex: -1 before the first line, else the last line with time ≤ t; monotone in t', () => {
    fc.assert(
      fc.property(fc.array(lineArb, { maxLength: 15 }), fc.double({ min: -10, max: 7000, noNaN: true }), fc.double({ min: 0, max: 100, noNaN: true }), (ls, time, dt) => {
        const lines: LyricLine[] = parseLrc(ls.map(fmt).join('\n'));
        const i = activeLineIndex(lines, time);
        if (!lines.length || time < lines[0].time) expect(i).toBe(-1);
        else {
          expect(lines[i].time).toBeLessThanOrEqual(time);
          if (i + 1 < lines.length) expect(lines[i + 1].time).toBeGreaterThan(time);
        }
        expect(activeLineIndex(lines, time + dt)).toBeGreaterThanOrEqual(i);
      }),
      { numRuns: 2000 }
    );
  });
});
