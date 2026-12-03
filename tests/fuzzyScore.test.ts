import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { fuzzyScore } from '../src/lib/fuzzyScore';

describe('Spotlight fuzzyScore', () => {
  it('regression: regex metacharacters in the query never throw (typing "(" or "c++" crashed Spotlight)', () => {
    for (const q of ['(', '[', 'c++', '*', '?', '\\', ')', '{1}', '$', '^', '|']) {
      expect(() => fuzzyScore(q, 'Calculator (c++) [beta]')).not.toThrow();
    }
    fc.assert(
      fc.property(fc.string(), fc.string(), (q, t) => {
        expect(() => fuzzyScore(q, t)).not.toThrow();
      }),
      { numRuns: 2000 }
    );
  });

  it('a metacharacter only matches where it literally appears', () => {
    expect(fuzzyScore('*', 'Finder')).toBe(-1);
    expect(fuzzyScore('c++', 'my c++ notes')).toBe(400);
  });

  it('a query that is a substring of the text always matches (score ≥ 200)', () => {
    fc.assert(
      fc.property(fc.string(), fc.nat(), fc.nat(), (t, a, b) => {
        const [i, j] = [a % (t.length + 1), b % (t.length + 1)].sort((x, y) => x - y);
        const q = t.slice(i, j);
        fc.pre(q.trim() === q && q.length > 0 && q.toLowerCase().length === q.length && t.toLowerCase().length === t.length);
        expect(fuzzyScore(q, t)).toBeGreaterThanOrEqual(200);
      }),
      { numRuns: 2000 }
    );
  });

  it('ranking tiers are ordered: exact > prefix > word-start > substring > subsequence', () => {
    expect(fuzzyScore('finder', 'Finder')).toBe(1000);
    expect(fuzzyScore('fin', 'Finder')).toBe(700);
    expect(fuzzyScore('edit', 'Text-Edit')).toBe(400);
    expect(fuzzyScore('nde', 'Finder')).toBe(200);
    expect(fuzzyScore('fdr', 'Finder')).toBe(50);
  });
});
