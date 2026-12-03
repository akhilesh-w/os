export type Op = '+' | '−' | '×' | '÷';

export interface CalcState {
  display: string;
  acc: number | null;
  pendingOp: Op | null;
  /** True right after an operator or equals: the next digit starts a new number. */
  fresh: boolean;
}

export type CalcAction =
  | { type: 'digit'; d: string }
  | { type: 'op'; op: Op }
  | { type: 'equals' }
  | { type: 'clear' }
  | { type: 'sign' }
  | { type: 'percent' }
  | { type: 'backspace' };

export const INITIAL_CALC: CalcState = { display: '0', acc: null, pendingOp: null, fresh: false };
const ERROR: CalcState = { display: 'Error', acc: null, pendingOp: null, fresh: true };
const MAX_DIGITS = 12;

function applyOp(a: number, b: number, op: Op): number {
  switch (op) {
    case '+': return a + b;
    case '−': return a - b;
    case '×': return a * b;
    case '÷': return b === 0 ? NaN : a / b;
  }
}

export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return 'Error';
  if (Object.is(n, -0)) return '0';
  // Up to 12 significant digits like the original Calculator.
  if (Math.abs(n) >= 1e12) return n.toExponential(6);
  const fixed = Math.round(n * 1e10) / 1e10;
  let s = String(fixed);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s;
}

/**
 * Pocket-calculator state machine: an operator shows the result of the
 * pending operation (2 + 3 + shows 5); equals applies the pending op once.
 */
export function calcReducer(s: CalcState, a: CalcAction): CalcState {
  const isError = s.display === 'Error';
  switch (a.type) {
    case 'digit': {
      if (s.fresh || isError) return { ...s, display: a.d === '.' ? '0.' : a.d, fresh: false };
      const prev = s.display;
      if (prev === '0' && a.d !== '.') return { ...s, display: a.d };
      if (a.d === '.' && prev.includes('.')) return s;
      if (prev.replace(/[-.]/g, '').length >= MAX_DIGITS) return s;
      return { ...s, display: prev + a.d };
    }
    case 'clear':
      return INITIAL_CALC;
    case 'sign': {
      const d = s.display;
      if (isError || d === '0') return s;
      return { ...s, display: d.startsWith('-') ? d.slice(1) : '-' + d };
    }
    case 'percent':
      return isError ? s : { ...s, display: formatNumber(parseFloat(s.display) / 100) };
    case 'backspace': {
      if (s.fresh || isError) return s;
      const d = s.display;
      return { ...s, display: d.length <= 1 || (d.length === 2 && d.startsWith('-')) ? '0' : d.slice(0, -1) };
    }
    case 'op': {
      if (isError) return s;
      const current = parseFloat(s.display);
      let acc = current;
      let display = s.display;
      if (s.pendingOp && s.acc !== null && !s.fresh) {
        acc = applyOp(s.acc, current, s.pendingOp);
        if (!Number.isFinite(acc)) return ERROR;
        display = formatNumber(acc);
      }
      return { display, acc, pendingOp: a.op, fresh: true };
    }
    case 'equals': {
      if (s.pendingOp == null || s.acc == null || isError) return s;
      const result = applyOp(s.acc, parseFloat(s.display), s.pendingOp);
      if (!Number.isFinite(result)) return ERROR;
      return { display: formatNumber(result), acc: result, pendingOp: null, fresh: true };
    }
  }
}
