/// <reference types="vite/client" />
import { describe, it, expect } from 'vitest';
import { ICON_PALETTE, LARGE_ICONS } from '../src/components/icons32';

const SRC = import.meta.glob('/src/components/PixelIcon.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const small = [...SRC['/src/components/PixelIcon.tsx'].matchAll(/^\s+'?([\w-]+)'?: '[\d ,#a-f]+',$/gm)].map(m => m[1]);

describe('icons', () => {
  it('every large icon is 32 rows × 32 known palette keys', () => {
    for (const [name, rows] of Object.entries(LARGE_ICONS)) {
      expect(rows.length, name).toBe(32);
      for (const row of rows) {
        expect(row.length, name).toBe(32);
        for (const c of row) expect(c === '.' || ICON_PALETTE[c] !== undefined, `${name}: '${c}'`).toBe(true);
      }
    }
  });

  it('small (16px) and large (32px) sets cover the same names', () => {
    expect(small.length).toBeGreaterThan(0);
    expect(Object.keys(LARGE_ICONS).sort()).toEqual([...small].sort());
  });
});
