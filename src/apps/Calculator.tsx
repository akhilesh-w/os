import { useEffect, useReducer } from 'react';
import { useWindowId } from '../components/Window';
import { useWindowStore } from '../store/windowStore';
import { isEditable } from '../lib/isEditable';
import { calcReducer, INITIAL_CALC, type Op } from '../lib/calculator';

const KEY_OPS: Record<string, Op> = { '+': '+', '-': '−', '*': '×', '/': '÷' };

export default function Calculator() {
  const [{ display, pendingOp, fresh }, dispatch] = useReducer(calcReducer, INITIAL_CALC);
  const pressDigit = (d: string) => dispatch({ type: 'digit', d });
  const pressOp = (op: Op) => dispatch({ type: 'op', op });
  const pressEquals = () => dispatch({ type: 'equals' });
  const clearAll = () => dispatch({ type: 'clear' });
  const toggleSign = () => dispatch({ type: 'sign' });
  const percent = () => dispatch({ type: 'percent' });

  // Keyboard input — only while this window is frontmost, and never when the
  // keystroke belongs to a text field or carries a modifier (⌘C etc.).
  const windowId = useWindowId();
  const isActiveWindow = useWindowStore(s => s.activeWindowId != null && s.activeWindowId === windowId);
  useEffect(() => {
    if (!isActiveWindow) return;
    const onKey = (e: KeyboardEvent) => {
      if (isEditable(e.target)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key;
      let handled = true;
      if (/^[0-9]$/.test(k) || k === '.') dispatch({ type: 'digit', d: k });
      else if (k in KEY_OPS) dispatch({ type: 'op', op: KEY_OPS[k] });
      else if (k === 'Enter' || k === '=') dispatch({ type: 'equals' });
      else if (k === 'Escape' || k === 'c' || k === 'C') dispatch({ type: 'clear' });
      else if (k === 'Backspace') dispatch({ type: 'backspace' });
      else if (k === '%') dispatch({ type: 'percent' });
      else handled = false;
      if (handled) e.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isActiveWindow]);

  return (
    <div
      style={{
        height: '100%',
        background: 'var(--plat-200)',
        padding: 10,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        fontFamily: 'var(--font-chicago)',
      }}
    >
      {/* LCD */}
      <div
        className="chrome-inset"
        style={{
          background: '#c7d3b7',
          color: '#1a2410',
          padding: '8px 12px',
          fontFamily: 'var(--font-monaco)',
          fontSize: display.length > 11 ? 20 : 28,
          textAlign: 'right',
          letterSpacing: '0.04em',
          minHeight: 44,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          overflow: 'hidden',
        }}
      >
        <span
          style={{
            display: 'inline-block',
            maxWidth: '100%',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {display}
        </span>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, 1fr)',
          gridAutoRows: '1fr',
          gap: 6,
          flex: 1,
        }}
      >
        <KeyButton kind="util" onClick={clearAll}>C</KeyButton>
        <KeyButton kind="util" onClick={toggleSign}>±</KeyButton>
        <KeyButton kind="util" onClick={percent}>%</KeyButton>
        <KeyButton kind="op" active={pendingOp === '÷' && fresh} onClick={() => pressOp('÷')}>÷</KeyButton>

        <KeyButton onClick={() => pressDigit('7')}>7</KeyButton>
        <KeyButton onClick={() => pressDigit('8')}>8</KeyButton>
        <KeyButton onClick={() => pressDigit('9')}>9</KeyButton>
        <KeyButton kind="op" active={pendingOp === '×' && fresh} onClick={() => pressOp('×')}>×</KeyButton>

        <KeyButton onClick={() => pressDigit('4')}>4</KeyButton>
        <KeyButton onClick={() => pressDigit('5')}>5</KeyButton>
        <KeyButton onClick={() => pressDigit('6')}>6</KeyButton>
        <KeyButton kind="op" active={pendingOp === '−' && fresh} onClick={() => pressOp('−')}>−</KeyButton>

        <KeyButton onClick={() => pressDigit('1')}>1</KeyButton>
        <KeyButton onClick={() => pressDigit('2')}>2</KeyButton>
        <KeyButton onClick={() => pressDigit('3')}>3</KeyButton>
        <KeyButton kind="op" active={pendingOp === '+' && fresh} onClick={() => pressOp('+')}>+</KeyButton>

        <KeyButton wide onClick={() => pressDigit('0')}>0</KeyButton>
        <KeyButton onClick={() => pressDigit('.')}>.</KeyButton>
        <KeyButton kind="op" onClick={pressEquals}>=</KeyButton>
      </div>
    </div>
  );
}

function KeyButton({
  children,
  onClick,
  kind = 'digit',
  active = false,
  wide = false,
}: {
  children: React.ReactNode;
  onClick: () => void;
  kind?: 'digit' | 'op' | 'util';
  active?: boolean;
  wide?: boolean;
}) {
  const bg =
    kind === 'op'
      ? active
        ? 'var(--plat-700)'
        : 'var(--plat-300)'
      : kind === 'util'
      ? 'var(--plat-100)'
      : 'var(--plat-200)';
  const color = kind === 'op' && active ? 'var(--plat-white)' : 'var(--plat-900)';
  return (
    <button
      className="chrome-outset"
      onClick={onClick}
      style={{
        gridColumn: wide ? 'span 2' : undefined,
        background: bg,
        color,
        fontFamily: 'var(--font-chicago)',
        fontSize: 18,
        cursor: 'pointer',
        padding: 0,
      }}
      onMouseDown={e => {
        e.currentTarget.classList.remove('chrome-outset');
        e.currentTarget.classList.add('chrome-inset');
      }}
      onMouseUp={e => {
        e.currentTarget.classList.remove('chrome-inset');
        e.currentTarget.classList.add('chrome-outset');
      }}
      onMouseLeave={e => {
        e.currentTarget.classList.remove('chrome-inset');
        e.currentTarget.classList.add('chrome-outset');
      }}
    >
      {children}
    </button>
  );
}

