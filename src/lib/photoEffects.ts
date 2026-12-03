// Pure pixel effects for Photo Booth. Every effect rewrites an RGBA frame in
// place (the canvas ImageData we just read) and leaves alpha at 255. They are
// written as flat loops over typed arrays so a 320×240 preview stays well
// inside a 30fps budget.

export interface Frame {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export type EffectId =
  | 'normal'
  | 'onebit'
  | 'colors256'
  | 'thermal'
  | 'xray'
  | 'sepia'
  | 'crt'
  | 'mirror'
  | 'pixelate';

export const EFFECTS: ReadonlyArray<{ id: EffectId; name: string }> = [
  { id: 'onebit', name: '1-bit' },
  { id: 'colors256', name: '256 Colors' },
  { id: 'thermal', name: 'Thermal' },
  { id: 'xray', name: 'X-Ray' },
  { id: 'normal', name: 'Normal' },
  { id: 'sepia', name: 'Sepia' },
  { id: 'crt', name: 'CRT' },
  { id: 'mirror', name: 'Mirror' },
  { id: 'pixelate', name: 'Pixelate' },
];

const EFFECT_IDS = new Set<string>(EFFECTS.map(e => e.id));

export function isEffectId(v: unknown): v is EffectId {
  return typeof v === 'string' && EFFECT_IDS.has(v);
}

export function effectName(id: EffectId): string {
  return EFFECTS.find(e => e.id === id)?.name ?? 'Normal';
}

/** Integer Rec.601 luma, 0–255. */
export function luma(r: number, g: number, b: number): number {
  return (r * 77 + g * 150 + b * 29) >> 8;
}

// ── Lookup tables, built once ────────────────────────────────────────────

function buildRamp(stops: Array<[number, number, number, number]>): Uint8Array {
  const lut = new Uint8Array(256 * 3);
  for (let v = 0; v < 256; v++) {
    let i = 0;
    while (i < stops.length - 2 && v > stops[i + 1][0]) i++;
    const [p0, r0, g0, b0] = stops[i];
    const [p1, r1, g1, b1] = stops[i + 1];
    const t = p1 === p0 ? 0 : Math.min(1, Math.max(0, (v - p0) / (p1 - p0)));
    lut[v * 3] = Math.round(r0 + (r1 - r0) * t);
    lut[v * 3 + 1] = Math.round(g0 + (g1 - g0) * t);
    lut[v * 3 + 2] = Math.round(b0 + (b1 - b0) * t);
  }
  return lut;
}

// Stops chosen so the ramp's own luma rises monotonically: cold → hot.
const THERMAL_LUT = buildRamp([
  [0, 0, 0, 0],
  [40, 0, 0, 140],
  [90, 120, 0, 170],
  [140, 220, 20, 40],
  [190, 255, 140, 0],
  [230, 255, 235, 60],
  [255, 255, 255, 255],
]);

const XRAY_LUT = (() => {
  const lut = new Uint8Array(256 * 3);
  for (let v = 0; v < 256; v++) {
    const g = 255 - v;
    lut[v * 3] = Math.round(g * 0.8);
    lut[v * 3 + 1] = Math.round(g * 0.9);
    lut[v * 3 + 2] = g;
  }
  return lut;
})();

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** Classic Mac 6×6×6 cube levels. */
export const CUBE_LEVELS = [0, 51, 102, 153, 204, 255] as const;

// Reused scratch buffers — effects run every frame, so avoid per-frame allocation.
let errBuf = new Int16Array(0);
let copyBuf = new Uint8ClampedArray(0);

function scratchErr(n: number): Int16Array {
  if (errBuf.length < n) errBuf = new Int16Array(n);
  else errBuf.fill(0, 0, n);
  return errBuf;
}

function scratchCopy(src: Uint8ClampedArray): Uint8ClampedArray {
  if (copyBuf.length < src.length) copyBuf = new Uint8ClampedArray(src.length);
  copyBuf.set(src);
  return copyBuf;
}

// ── Effects ──────────────────────────────────────────────────────────────

/** Atkinson dithering to pure black/white — the MacPaint / HyperCard look. */
function oneBit({ data, width: w, height: h }: Frame) {
  const n = w * h;
  const err = scratchErr(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) err[i] = luma(data[p], data[p + 1], data[p + 2]);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      const old = err[i];
      const v = old < 128 ? 0 : 255;
      const e = (old - v) >> 3;
      if (e !== 0) {
        if (x + 1 < w) err[i + 1] += e;
        if (x + 2 < w) err[i + 2] += e;
        if (y + 1 < h) {
          if (x > 0) err[i + w - 1] += e;
          err[i + w] += e;
          if (x + 1 < w) err[i + w + 1] += e;
          if (y + 2 < h) err[i + 2 * w] += e;
        }
      }
      const p = i << 2;
      data[p] = data[p + 1] = data[p + 2] = v;
      data[p + 3] = 255;
    }
  }
}

/** Ordered-dithered posterize onto the 216-color Mac system cube. */
function colors256({ data, width: w, height: h }: Frame) {
  for (let y = 0; y < h; y++) {
    const brow = (y & 3) << 2;
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) << 2;
      // Threshold offset in units of one cube step (51), centred on zero.
      const t = ((BAYER4[brow + (x & 3)] + 0.5) / 16 - 0.5) * 51;
      for (let c = 0; c < 3; c++) {
        let lvl = Math.round((data[p + c] + t) / 51);
        if (lvl < 0) lvl = 0;
        else if (lvl > 5) lvl = 5;
        data[p + c] = lvl * 51;
      }
      data[p + 3] = 255;
    }
  }
}

function lutEffect(lut: Uint8Array) {
  return ({ data }: Frame) => {
    for (let p = 0; p < data.length; p += 4) {
      const v = luma(data[p], data[p + 1], data[p + 2]) * 3;
      data[p] = lut[v];
      data[p + 1] = lut[v + 1];
      data[p + 2] = lut[v + 2];
      data[p + 3] = 255;
    }
  };
}

function sepia({ data }: Frame) {
  for (let p = 0; p < data.length; p += 4) {
    const r = data[p], g = data[p + 1], b = data[p + 2];
    data[p] = r * 0.393 + g * 0.769 + b * 0.189;
    data[p + 1] = r * 0.349 + g * 0.686 + b * 0.168;
    data[p + 2] = r * 0.272 + g * 0.534 + b * 0.131;
    data[p + 3] = 255;
  }
}

/** Scanline period in rows — scales with frame height so a 640×480 capture looks like the 320×240 preview. */
export function scanlinePeriod(height: number): number {
  return Math.max(2, Math.round(height / 120));
}

/** Scanlines + a one-pixel red/blue convergence error. */
function crt({ data, width: w, height: h }: Frame) {
  const src = scratchCopy(data);
  const period = scanlinePeriod(h);
  const shift = Math.max(1, Math.round(w / 320));
  for (let y = 0; y < h; y++) {
    const dark = y % period === period - 1;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const p = (row + x) << 2;
      const rx = x - shift < 0 ? 0 : x - shift;
      const bx = x + shift >= w ? w - 1 : x + shift;
      let r = src[((row + rx) << 2)];
      let g = src[p + 1];
      let b = src[((row + bx) << 2) + 2];
      if (dark) {
        r *= 0.45; g *= 0.45; b *= 0.45;
      } else {
        r = r * 1.08 + 6; g = g * 1.08 + 6; b = b * 1.08 + 6;
      }
      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = b;
      data[p + 3] = 255;
    }
  }
}

/** Left half reflected onto the right half. */
function mirror({ data, width: w, height: h }: Frame) {
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const p = (row + x) << 2;
      const sx = w - 1 - x;
      if (sx < x) {
        const s = (row + sx) << 2;
        data[p] = data[s];
        data[p + 1] = data[s + 1];
        data[p + 2] = data[s + 2];
      }
      data[p + 3] = 255;
    }
  }
}

/** Block edge in pixels for a frame of this width (≈48 blocks across). */
export function pixelateBlockSize(width: number): number {
  return Math.max(2, Math.round(width / 48));
}

function pixelate({ data, width: w, height: h }: Frame) {
  const bs = pixelateBlockSize(w);
  for (let by = 0; by < h; by += bs) {
    const yEnd = Math.min(h, by + bs);
    for (let bx = 0; bx < w; bx += bs) {
      const xEnd = Math.min(w, bx + bs);
      let r = 0, g = 0, b = 0;
      for (let y = by; y < yEnd; y++) {
        for (let x = bx; x < xEnd; x++) {
          const p = (y * w + x) << 2;
          r += data[p]; g += data[p + 1]; b += data[p + 2];
        }
      }
      const n = (yEnd - by) * (xEnd - bx);
      r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n);
      for (let y = by; y < yEnd; y++) {
        for (let x = bx; x < xEnd; x++) {
          const p = (y * w + x) << 2;
          data[p] = r; data[p + 1] = g; data[p + 2] = b; data[p + 3] = 255;
        }
      }
    }
  }
}

const IMPL: Record<EffectId, (f: Frame) => void> = {
  normal: () => {},
  onebit: oneBit,
  colors256,
  thermal: lutEffect(THERMAL_LUT),
  xray: lutEffect(XRAY_LUT),
  sepia,
  crt,
  mirror,
  pixelate,
};

/** Apply `id` to `frame` in place. Unknown ids fall back to Normal. */
export function applyEffect(id: EffectId, frame: Frame): void {
  if (frame.width < 1 || frame.height < 1) return;
  (isEffectId(id) ? IMPL[id] : IMPL.normal)(frame);
}

// ── Strip composition ────────────────────────────────────────────────────

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StripLayout {
  width: number;
  height: number;
  border: number;
  /** Extra white below the last frame, where the caption sits. */
  footer: number;
  frames: Rect[];
}

/**
 * Geometry for a classic vertical photo-booth strip: `count` frames of
 * frameW×frameH stacked in a white card, an even border around and between
 * them, and a deeper margin at the bottom for the caption.
 */
export function stripLayout(frameW: number, frameH: number, count = 4): StripLayout {
  const fw = Math.max(1, Math.round(frameW));
  const fh = Math.max(1, Math.round(frameH));
  const n = Math.max(1, Math.floor(count));
  const border = Math.max(4, Math.round(fw * 0.06));
  const footer = border * 3;
  const frames: Rect[] = [];
  for (let i = 0; i < n; i++) frames.push({ x: border, y: border + i * (fh + border), w: fw, h: fh });
  return {
    width: fw + border * 2,
    height: border + n * (fh + border) + footer,
    border,
    footer,
    frames,
  };
}
