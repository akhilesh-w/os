import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  EFFECTS,
  CUBE_LEVELS,
  applyEffect,
  isEffectId,
  pixelateBlockSize,
  stripLayout,
  type EffectId,
  type Frame,
} from '../src/lib/photoEffects';

const IDS = EFFECTS.map(e => e.id);

/** An opaque RGBA frame of random pixels. */
const frameArb = (maxW = 24, maxH = 18): fc.Arbitrary<Frame> =>
  fc
    .record({ width: fc.integer({ min: 1, max: maxW }), height: fc.integer({ min: 1, max: maxH }) })
    .chain(({ width, height }) =>
      fc.uint8Array({ minLength: width * height * 3, maxLength: width * height * 3 }).map(rgb => {
        const data = new Uint8ClampedArray(width * height * 4);
        for (let i = 0; i < width * height; i++) {
          data[i * 4] = rgb[i * 3];
          data[i * 4 + 1] = rgb[i * 3 + 1];
          data[i * 4 + 2] = rgb[i * 3 + 2];
          data[i * 4 + 3] = 255;
        }
        return { data, width, height };
      })
    );

const clone = (f: Frame): Frame => ({ data: new Uint8ClampedArray(f.data), width: f.width, height: f.height });
const run = (id: EffectId, f: Frame): Frame => {
  const out = clone(f);
  applyEffect(id, out);
  return out;
};

/** w×1 frame whose pixels are gray levels `levels`. */
const grayRow = (levels: number[]): Frame => {
  const data = new Uint8ClampedArray(levels.length * 4);
  levels.forEach((v, i) => data.set([v, v, v, 255], i * 4));
  return { data, width: levels.length, height: 1 };
};
const lumaF = (d: Uint8ClampedArray, p: number) => 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];

describe('photo effects', () => {
  it('effect ids are unique and recognised; there are nine of them', () => {
    expect(new Set(IDS).size).toBe(IDS.length);
    expect(IDS.length).toBe(9);
    for (const id of IDS) expect(isEffectId(id)).toBe(true);
    for (const bad of ['', 'constructor', '__proto__', 'NORMAL', 'toString']) expect(isEffectId(bad)).toBe(false);
  });

  it('every effect keeps dimensions and buffer length, leaves alpha at 255, and never throws (incl. 1×1, odd sizes)', () => {
    fc.assert(
      fc.property(frameArb(), fc.constantFrom(...IDS), (f, id) => {
        const out = run(id, f);
        expect(out.width).toBe(f.width);
        expect(out.height).toBe(f.height);
        expect(out.data.length).toBe(f.width * f.height * 4);
        for (let p = 3; p < out.data.length; p += 4) expect(out.data[p]).toBe(255);
      }),
      { numRuns: 600 }
    );
  });

  it('survives degenerate and long thin frames', () => {
    for (const [w, h] of [[1, 1], [1, 7], [7, 1], [2, 2], [3, 5], [321, 1], [1, 241]]) {
      for (const id of IDS) {
        const f: Frame = { data: new Uint8ClampedArray(w * h * 4).fill(200), width: w, height: h };
        expect(() => applyEffect(id, f)).not.toThrow();
      }
    }
  });

  it('Normal is the identity', () => {
    fc.assert(
      fc.property(frameArb(), f => {
        expect(run('normal', f).data).toEqual(f.data);
      })
    );
  });

  it('Mirror is idempotent and leaves the left half untouched; the result is symmetric', () => {
    fc.assert(
      fc.property(frameArb(), f => {
        const once = run('mirror', f);
        expect(run('mirror', once).data).toEqual(once.data);
        const { width: w, height: h } = f;
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            const p = (y * w + x) * 4;
            const q = (y * w + (w - 1 - x)) * 4;
            expect([once.data[p], once.data[p + 1], once.data[p + 2]]).toEqual([once.data[q], once.data[q + 1], once.data[q + 2]]);
            if (x <= w - 1 - x) expect([once.data[p], once.data[p + 1], once.data[p + 2]]).toEqual([f.data[p], f.data[p + 1], f.data[p + 2]]);
          }
      })
    );
  });

  it('1-bit output is pure black or pure white', () => {
    fc.assert(
      fc.property(frameArb(), f => {
        const out = run('onebit', f);
        for (let p = 0; p < out.data.length; p += 4) {
          expect(out.data[p] === 0 || out.data[p] === 255).toBe(true);
          expect(out.data[p + 1]).toBe(out.data[p]);
          expect(out.data[p + 2]).toBe(out.data[p]);
        }
      })
    );
  });

  it('1-bit maps solid black to black and solid white to white', () => {
    expect([...run('onebit', grayRow(Array(9).fill(0))).data].filter((_, i) => i % 4 !== 3).every(v => v === 0)).toBe(true);
    expect([...run('onebit', grayRow(Array(9).fill(255))).data].every(v => v === 255)).toBe(true);
  });

  it('256 Colors output stays on the 6×6×6 cube', () => {
    const levels = new Set<number>(CUBE_LEVELS);
    fc.assert(
      fc.property(frameArb(), f => {
        const out = run('colors256', f);
        for (let p = 0; p < out.data.length; p += 4)
          for (let c = 0; c < 3; c++) expect(levels.has(out.data[p + c])).toBe(true);
      })
    );
  });

  it('Pixelate output is constant within each block', () => {
    fc.assert(
      fc.property(frameArb(110, 20), f => {
        const out = run('pixelate', f);
        const bs = pixelateBlockSize(f.width);
        const { width: w, height: h } = f;
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            const p = (y * w + x) * 4;
            const q = (Math.floor(y / bs) * bs * w + Math.floor(x / bs) * bs) * 4;
            expect([out.data[p], out.data[p + 1], out.data[p + 2]]).toEqual([out.data[q], out.data[q + 1], out.data[q + 2]]);
          }
      })
    );
  });

  it('every effect is deterministic', () => {
    fc.assert(
      fc.property(frameArb(), fc.constantFrom(...IDS), (f, id) => {
        expect(run(id, f).data).toEqual(run(id, f).data);
      })
    );
  });

  it('pixel-wise effects (Thermal, X-Ray, Sepia) depend only on the pixel itself', () => {
    fc.assert(
      fc.property(frameArb(), fc.constantFrom<EffectId>('thermal', 'xray', 'sepia'), (f, id) => {
        const out = run(id, f);
        const n = f.width * f.height;
        for (let i = 0; i < n; i++) {
          const single = run(id, { data: f.data.slice(i * 4, i * 4 + 4), width: 1, height: 1 });
          expect([...out.data.slice(i * 4, i * 4 + 4)]).toEqual([...single.data]);
        }
      }),
      { numRuns: 60 }
    );
  });

  const ramp = grayRow(Array.from({ length: 256 }, (_, v) => v));

  it('on a gray ramp: Thermal and Sepia brighten monotonically, X-Ray darkens monotonically', () => {
    const thermal = run('thermal', ramp).data;
    const sepia = run('sepia', ramp).data;
    const xray = run('xray', ramp).data;
    for (let v = 1; v < 256; v++) {
      const p = v * 4, q = (v - 1) * 4;
      expect(lumaF(thermal, p)).toBeGreaterThanOrEqual(lumaF(thermal, q) - 1);
      for (let c = 0; c < 3; c++) {
        expect(sepia[p + c]).toBeGreaterThanOrEqual(sepia[q + c]);
        expect(xray[p + c]).toBeLessThanOrEqual(xray[q + c]);
      }
    }
    expect(lumaF(thermal, 0)).toBeLessThan(lumaF(thermal, 255 * 4));
    // X-Ray is inverted grayscale with a blue cast.
    expect(xray[2]).toBe(255);
    expect(xray[0]).toBeLessThan(xray[2]);
    expect([xray[255 * 4], xray[255 * 4 + 1], xray[255 * 4 + 2]]).toEqual([0, 0, 0]);
  });

  it('Sepia renders gray as warm (r ≥ g ≥ b)', () => {
    const s = run('sepia', ramp).data;
    for (let v = 0; v < 256; v++) {
      expect(s[v * 4]).toBeGreaterThanOrEqual(s[v * 4 + 1]);
      expect(s[v * 4 + 1]).toBeGreaterThanOrEqual(s[v * 4 + 2]);
    }
  });

  it('unknown effect ids fall back to Normal', () => {
    fc.assert(
      fc.property(frameArb(), f => {
        expect(run('bogus' as EffectId, f).data).toEqual(f.data);
      }),
      { numRuns: 30 }
    );
  });
});

describe('stripLayout', () => {
  it('stacks `count` equal frames inside a white card with even borders and a deeper footer', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 2000 }), fc.integer({ min: 1, max: 2000 }), fc.integer({ min: 1, max: 8 }), (fw, fh, n) => {
        const L = stripLayout(fw, fh, n);
        expect(L.frames.length).toBe(n);
        expect(L.border).toBeGreaterThan(0);
        expect(L.footer).toBeGreaterThan(L.border);
        for (const [i, r] of L.frames.entries()) {
          expect([r.w, r.h]).toEqual([fw, fh]);
          expect(r.x).toBe(L.border);
          expect(r.x + r.w + L.border).toBe(L.width);
          if (i === 0) expect(r.y).toBe(L.border);
          else expect(r.y - (L.frames[i - 1].y + fh)).toBe(L.border);
        }
        const last = L.frames[n - 1];
        expect(L.height - (last.y + last.h)).toBe(L.border + L.footer);
        expect(Number.isInteger(L.width) && Number.isInteger(L.height)).toBe(true);
      })
    );
  });

  it('defaults to four frames', () => {
    expect(stripLayout(320, 240).frames.length).toBe(4);
  });
});
