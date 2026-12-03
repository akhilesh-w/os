import { useEffect, useRef } from 'react';
import { useWindowId } from '../../components/Window';
import { useWindowStore } from '../../store/windowStore';
import { isEditable } from '../../lib/isEditable';

/** True while this window is frontmost and the key isn't meant for a form control. */
export function useActiveWindowKeys(handler: (e: KeyboardEvent) => void) {
  const windowId = useWindowId();
  const active = useWindowStore(s => s.activeWindowId != null && s.activeWindowId === windowId);
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (isEditable(e.target)) return;
      const tag = e.target instanceof HTMLElement ? e.target.tagName : '';
      // A focused pop-up menu owns the arrows; a focused button owns Enter/Space.
      if (tag === 'SELECT' || (tag === 'BUTTON' && (e.key === 'Enter' || e.key === ' '))) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      ref.current(e);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active]);
}
