import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isRecord, sanitizedMerge } from '../lib/safe';

export interface IconPosition {
  x: number;
  y: number;
}

interface DesktopStore {
  /** Persisted overrides keyed by icon id. Icons missing from this map fall back to runtime defaults. */
  positions: Record<string, IconPosition>;
  setPosition: (id: string, x: number, y: number) => void;
  resetPositions: () => void;
}

export const useDesktopStore = create<DesktopStore>()(
  persist(
    set => ({
      positions: {},
      setPosition: (id, x, y) =>
        set(state => ({ positions: { ...state.positions, [id]: { x, y } } })),
      resetPositions: () => set({ positions: {} }),
    }),
    {
      name: 'os.akhileshw.xyz:desktop-icons:v1',
      merge: sanitizedMerge<DesktopStore>(p => {
        const positions: Record<string, IconPosition> = {};
        if (isRecord(p.positions)) {
          for (const [id, pos] of Object.entries(p.positions)) {
            if (isRecord(pos) && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
              positions[id] = { x: pos.x as number, y: pos.y as number };
            }
          }
        }
        return { positions };
      }),
    }
  )
);
