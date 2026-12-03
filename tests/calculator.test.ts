import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { calcReducer, formatNumber, INITIAL_CALC, type CalcAction, type CalcState, type Op } from '../src/lib/calculator';

const OPS: Op[] = ['+', '−', '×', '÷'];
const actionArb: fc.Arbitrary<CalcAction> = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom(...'0123456789.'.split('')).map(d => ({ type: 'digit' as const, d })) },
  { weight: 3, arbitrary: fc.constantFrom(...OPS).map(op => ({ type: 'op' as const, op })) },
  { weight: 2, arbitrary: fc.constant({ type: 'equals' as const }) },
  fc.constantFrom<CalcAction>({ type: 'clear' }, { type: 'sign' }, { type: 'percent' }, { type: 'backspace' })
);
const run = (actions: CalcAction[], from: CalcState = INITIAL_CALC) => actions.reduce(calcReducer, from);
const keys = (s: string): CalcAction[] =>
  s.split(' ').flatMap((tok): CalcAction[] =>
    tok === '=' ? [{ type: 'equals' }] : (OPS as string[]).includes(tok) ? [{ type: 'op', op: tok as Op }] : tok.split('').map((d): CalcAction => ({ type: 'digit', d }))
  );

describe('calculator state machine', () => {
  it('invariant: the display is always "Error" or a finite number — never NaN / Infinity / "-"', () => {
    fc.assert(
      fc.property(fc.array(actionArb, { maxLength: 60 }), actions => {
        let s = INITIAL_CALC;
        for (const a of actions) {
          s = calcReducer(s, a);
          if (s.display === 'Error') {
            expect(s.acc).toBeNull();
            expect(s.pendingOp).toBeNull();
            continue;
          }
          expect(Number.isFinite(parseFloat(s.display))).toBe(true);
          expect(s.display).not.toMatch(/NaN|Infinity/);
          if (s.acc !== null) expect(Number.isFinite(s.acc)).toBe(true);
        }
      }),
      { numRuns: 3000 }
    );
  });

  it('invariant: typing never exceeds 12 digits and never yields two decimal points', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...'0123456789.'.split('')), { maxLength: 40 }), ds => {
        const s = run(ds.map(d => ({ type: 'digit', d })));
        expect(s.display.replace(/[-.]/g, '').length).toBeLessThanOrEqual(12);
        expect(s.display.split('.').length).toBeLessThanOrEqual(2);
      }),
      { numRuns: 2000 }
    );
  });

  it('chaining: "a op b op" shows the result of "a op b" (2 + 3 + shows 5)', () => {
    expect(run(keys('2 + 3 +')).display).toBe('5');
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 9999 }), fc.integer({ min: 1, max: 9999 }), fc.constantFrom(...OPS), fc.constantFrom(...OPS), (a, b, op1, op2) => {
        const chained = run(keys(`${a} ${op1} ${b} ${op2}`)).display;
        const equals = run(keys(`${a} ${op1} ${b} =`)).display;
        expect(chained).toBe(equals);
      }),
      { numRuns: 1000 }
    );
  });

  it('integer arithmetic within 12 digits is exact', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 999999 }), fc.integer({ min: 0, max: 999999 }), (a, b) => {
        expect(run(keys(`${a} + ${b} =`)).display).toBe(String(a + b));
        expect(run(keys(`${a} × ${b} =`)).display).toBe(formatNumber(a * b));
        expect(run(keys(`${a} − ${b} =`)).display).toBe(String(a - b));
      }),
      { numRuns: 1000 }
    );
  });

  it('division by zero is an Error state, and the next digit recovers', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 99999 }), fc.constantFrom(...'0123456789'.split('')), (a, d) => {
        const err = run(keys(`${a} ÷ 0 =`));
        expect(err.display).toBe('Error');
        expect(calcReducer(err, { type: 'digit', d }).display).toBe(d);
        expect(calcReducer(err, { type: 'op', op: '+' })).toBe(err);
      }),
      { numRuns: 300 }
    );
  });

  it('equals with nothing pending, and backspace right after a result, are no-ops', () => {
    fc.assert(
      fc.property(fc.array(actionArb, { maxLength: 30 }), actions => {
        const s = run(actions);
        if (s.pendingOp == null) expect(calcReducer(s, { type: 'equals' })).toBe(s);
        if (s.fresh) expect(calcReducer(s, { type: 'backspace' })).toBe(s);
      }),
      { numRuns: 2000 }
    );
  });

  it('± twice is the identity; C always returns to the initial state', () => {
    fc.assert(
      fc.property(fc.array(actionArb, { maxLength: 30 }), actions => {
        const s = run(actions);
        expect(run([{ type: 'sign' }, { type: 'sign' }], s).display).toBe(s.display);
        expect(calcReducer(s, { type: 'clear' })).toEqual(INITIAL_CALC);
      }),
      { numRuns: 2000 }
    );
  });

  it('formatNumber never returns "-0", "NaN" or a trailing dot', () => {
    fc.assert(
      fc.property(fc.double(), n => {
        const f = formatNumber(n);
        expect(f).not.toBe('-0');
        expect(f).not.toMatch(/NaN|Infinity|\.$/);
      }),
      { numRuns: 3000 }
    );
  });
});
