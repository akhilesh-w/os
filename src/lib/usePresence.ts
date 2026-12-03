import { useEffect, useState } from 'react';

/** Keeps an overlay mounted for `exitMs` after `open` goes false so it can play an exit animation. */
export function usePresence(open: boolean, exitMs: number): { mounted: boolean; closing: boolean } {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  useEffect(() => {
    if (open || !mounted) return;
    const t = window.setTimeout(() => setMounted(false), exitMs);
    return () => window.clearTimeout(t);
  }, [open, mounted, exitMs]);
  return { mounted: open || mounted, closing: !open && mounted };
}
