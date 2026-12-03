export const MENU_BAR_H = 22;
/** Dock sits at bottom-4 and is ~50px tall; new windows keep clear of it. */
export const DOCK_CLEARANCE = 76;
const CASCADE = 24;
const MARGIN = 16;
const MIN_W = 220;
const MIN_H = 140;

export interface Rect { x: number; y: number; width: number; height: number }

/**
 * Where a new window opens when n are already open: fitted to the viewport and
 * cascading diagonally through the middle of the free area (between menu bar
 * and dock), wrapping before it would run off-screen.
 */
export function placeWindow(n: number, width: number, height: number, vw: number, vh: number): Rect {
  const areaH = Math.max(MIN_H, vh - MENU_BAR_H - DOCK_CLEARANCE);
  const w = Math.max(MIN_W, Math.min(width, vw - MARGIN * 2));
  const h = Math.max(MIN_H, Math.min(height, areaH - MARGIN));
  const cx = Math.max(0, Math.round((vw - w) / 2));
  const cy = MENU_BAR_H + Math.max(0, Math.round((areaH - h) / 2));
  // Start up-left of center so the cascade stays balanced around the middle.
  const roomX = Math.max(0, vw - w - cx);
  const roomY = Math.max(0, MENU_BAR_H + areaH - h - cy);
  const steps = Math.max(1, Math.min(6, Math.floor(Math.min(roomX, roomY) / CASCADE) * 2 + 1));
  const k = n % steps;
  const back = Math.floor((steps - 1) / 2);
  return {
    x: Math.max(0, cx + (k - back) * CASCADE),
    y: Math.max(MENU_BAR_H, cy + (k - back) * CASCADE),
    width: w,
    height: h,
  };
}
