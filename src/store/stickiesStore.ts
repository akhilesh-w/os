import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { hasOwn, isRecord, sanitizedMerge } from '../lib/safe';

export type StickyColor = 'yellow' | 'pink' | 'blue' | 'green' | 'purple';

export interface Sticky {
  id: string;
  content: string;
  color: StickyColor;
  createdAt: number;
}

interface StickiesStore {
  stickies: Record<string, Sticky>;
  order: string[];
  create: (initial?: Partial<Pick<Sticky, 'content' | 'color'>>) => Sticky;
  update: (id: string, content: string) => void;
  setColor: (id: string, color: StickyColor) => void;
  remove: (id: string) => void;
  list: () => Sticky[];
}

const COLORS: StickyColor[] = ['yellow', 'pink', 'blue', 'green', 'purple'];

const DEFAULT_CONTENT = `Stickies

Type to edit. Drag the title bar to move.
Click + to make another. Use the swatch to recolor.

— akhilesh`;

let counter = 0;
function nextId(): string {
  counter += 1;
  return `sticky-${Date.now().toString(36)}-${counter}`;
}

export const useStickiesStore = create<StickiesStore>()(
  persist(
    (set, get) => ({
      stickies: {},
      order: [],

      create: (initial) => {
        const existing = get().order.length;
        const id = nextId();
        const sticky: Sticky = {
          id,
          content: initial?.content ?? (existing === 0 ? DEFAULT_CONTENT : ''),
          color: initial?.color ?? COLORS[existing % COLORS.length],
          createdAt: Date.now(),
        };
        set(state => ({
          stickies: { ...state.stickies, [id]: sticky },
          order: [...state.order, id],
        }));
        return sticky;
      },

      update: (id, content) => {
        set(state => {
          if (!hasOwn(state.stickies, id)) return state;
          return { stickies: { ...state.stickies, [id]: { ...state.stickies[id], content } } };
        });
      },

      setColor: (id, color) => {
        set(state => {
          if (!hasOwn(state.stickies, id)) return state;
          return { stickies: { ...state.stickies, [id]: { ...state.stickies[id], color } } };
        });
      },

      remove: (id) => {
        set(state => {
          if (!hasOwn(state.stickies, id)) return state;
          const { [id]: _gone, ...rest } = state.stickies;
          return {
            stickies: rest,
            order: state.order.filter(x => x !== id),
          };
        });
      },

      list: () => {
        const { stickies, order } = get();
        return order.map(id => stickies[id]).filter(Boolean);
      },
    }),
    {
      name: 'os.akhileshw.xyz:stickies:v1',
      merge: sanitizedMerge<StickiesStore>(p => {
        const stickies: Record<string, Sticky> = {};
        const order: string[] = [];
        const raw = isRecord(p.stickies) ? p.stickies : {};
        for (const id of Array.isArray(p.order) ? p.order : []) {
          const s = typeof id === 'string' && hasOwn(raw, id) ? raw[id] : null;
          if (stickies[id as string] || !isRecord(s) || typeof s.content !== 'string') continue;
          const color = COLORS.includes(s.color as StickyColor) ? (s.color as StickyColor) : 'yellow';
          stickies[id as string] = { id: id as string, content: s.content, color, createdAt: Number(s.createdAt) || 0 };
          order.push(id as string);
        }
        return { stickies, order };
      }),
    }
  )
);

export const STICKY_COLOR_STYLES: Record<StickyColor, { bg: string; bgDeep: string }> = {
  yellow: { bg: '#fff8a8', bgDeep: '#eedf60' },
  pink:   { bg: '#ffc7d6', bgDeep: '#e98caa' },
  blue:   { bg: '#bee3ff', bgDeep: '#7fbef0' },
  green:  { bg: '#caf0a8', bgDeep: '#92cc70' },
  purple: { bg: '#e0c8ff', bgDeep: '#b88de8' },
};
