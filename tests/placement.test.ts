import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { DOCK_CLEARANCE, MENU_BAR_H, placeWindow } from '../src/lib/placement';

const vwArb = fc.integer({ min: 320, max: 3840 });
const vhArb = fc.integer({ min: 480, max: 2160 });
const sizeArb = fc.integer({ min: 0, max: 2000 });

describe('placeWindow', () => {
  it('new windows open fully on-screen, below the menu bar and clear of the dock', () => {
    fc.assert(
      fc.property(fc.nat(50), sizeArb, sizeArb, vwArb, vhArb, (n, w, h, vw, vh) => {
        const r = placeWindow(n, w, h, vw, vh);
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.x + r.width).toBeLessThanOrEqual(vw);
        expect(r.y).toBeGreaterThanOrEqual(MENU_BAR_H);
        expect(r.y + r.height).toBeLessThanOrEqual(vh - DOCK_CLEARANCE);
      }),
      { numRuns: 3000 }
    );
  });

  it('never grows a window beyond its default size, and keeps the default when it fits', () => {
    fc.assert(
      fc.property(fc.nat(10), fc.integer({ min: 220, max: 700 }), fc.integer({ min: 140, max: 500 }), (n, w, h) => {
        const r = placeWindow(n, w, h, 1440, 900);
        expect(r.width).toBe(w);
        expect(r.height).toBe(h);
      }),
      { numRuns: 1000 }
    );
  });

  it('consecutive windows do not open exactly on top of each other on a desktop-size screen', () => {
    fc.assert(
      fc.property(fc.nat(20), fc.integer({ min: 220, max: 720 }), fc.integer({ min: 140, max: 540 }), (n, w, h) => {
        const a = placeWindow(n, w, h, 1440, 900);
        const b = placeWindow(n + 1, w, h, 1440, 900);
        expect(a.x === b.x && a.y === b.y).toBe(false);
      }),
      { numRuns: 1000 }
    );
  });
});
