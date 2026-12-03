import { indexById } from './safe';

/**
 * Theme registry. Each theme is applied via a `data-theme` attribute on
 * <html>; corresponding CSS variable overrides and selectors live in
 * src/index.css. Sounds and fonts are theme-aware too: see lib/sounds.ts.
 *
 * Platinum is the project's home identity (matches CLAUDE.md). The other
 * themes are escape hatches the user can opt into from Control Panels;
 * each ships with its own default wallpaper.
 */

export type ThemeId = 'platinum' | 'aqua' | 'winxp' | 'win98' | 'nextstep';

export interface Theme {
  id: ThemeId;
  name: string;
  /** Tagline shown in the Control Panels picker. */
  description: string;
  /** Era for the About panel ("Macintosh System Platinum", etc.). */
  systemLabel: string;
  /** Snapped automatically when this theme is selected. */
  defaultWallpaperId: string;
  /**
   * How windows resize, matching each OS's real behavior:
   * - 'corner'  — bottom-right size box only (System 7/Platinum, and Aqua
   *               10.0–10.4, which predates Lion's edge-drag)
   * - 'edges'   — every edge and corner (Windows 98 / XP)
   * - 'bottom'  — bottom edge + bottom corners (NeXTSTEP's resize bar)
   */
  resizeMode: 'corner' | 'edges' | 'bottom';
}

export const THEMES: Theme[] = [
  {
    id: 'platinum',
    name: 'Platinum',
    description: 'Mac OS 8 / 9 — chunky pixel chrome, navy selection, pinstripe title bars.',
    systemLabel: 'Macintosh System Platinum',
    defaultWallpaperId: 'dusk',
    resizeMode: 'corner',
  },
  {
    id: 'aqua',
    name: 'Aqua',
    description: 'Mac OS X 10.0–10.4 — soft gradients, traffic lights, Lucida Grande.',
    systemLabel: 'Mac OS X · Aqua',
    defaultWallpaperId: 'azul',
    resizeMode: 'corner',
  },
  {
    id: 'winxp',
    name: 'Windows XP',
    description: 'Luna Blue — bright blue title bars, rounded chrome, Tahoma type.',
    systemLabel: 'Microsoft Windows XP · Luna',
    defaultWallpaperId: 'bliss',
    resizeMode: 'edges',
  },
  {
    id: 'win98',
    name: 'Windows 98',
    description: 'Classic Win9x gray — chunky 3D bevels, navy title bar, MS Sans.',
    systemLabel: 'Microsoft Windows 98',
    defaultWallpaperId: 'win98-teal',
    resizeMode: 'edges',
  },
  {
    id: 'nextstep',
    name: 'NeXTSTEP',
    description: 'Steve Jobs\'s NeXT (1989) — dark slate with diagonal hatch, Helvetica.',
    systemLabel: 'NeXTSTEP · NeXT Computer',
    defaultWallpaperId: 'nextstep-slate',
    resizeMode: 'bottom',
  },
];

const THEMES_BY_ID = indexById(THEMES);

export function getTheme(id: string): Theme {
  return THEMES_BY_ID[id] ?? THEMES[0];
}
