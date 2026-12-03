import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { WindowState } from '../types';
import { APPS_BY_ID } from '../apps/registry';
import { isRecord } from '../lib/safe';
import { placeWindow } from '../lib/placement';
import { playOpen, playClose } from '../lib/sounds';

interface WindowStore {
  windows: WindowState[];
  maxZIndex: number;
  activeWindowId: string | null;
  launchTokens: Record<string, number>;
  openWindow: (appId: string, params?: Record<string, unknown>) => void;
  closeWindow: (id: string) => void;
  closeAllForApp: (appId: string) => void;
  minimizeWindow: (id: string) => void;
  maximizeWindow: (id: string) => void;
  focusWindow: (id: string) => void;
  updateWindowPosition: (id: string, x: number, y: number) => void;
  updateWindowSize: (id: string, width: number, height: number) => void;
  setWindowTitle: (id: string, title: string) => void;
}

// maxZIndex is persisted and bumps on every focus, so across visits it would
// eventually climb past the Dock (9998) / MenuBar (9999). Re-rank compactly
// once it gets high.
const Z_BASE = 10;
const Z_CEILING = 5000;
function compactZ(windows: WindowState[]): { windows: WindowState[]; maxZIndex: number } {
  const order = [...windows].sort((a, b) => a.zIndex - b.zIndex).map(w => w.id);
  const rank = new Map(order.map((id, i) => [id, Z_BASE + 1 + i]));
  return {
    windows: windows.map(w => ({ ...w, zIndex: rank.get(w.id)! })),
    maxZIndex: Z_BASE + windows.length,
  };
}
function withCompactZ<T extends { windows: WindowState[]; maxZIndex: number }>(next: T): T {
  return next.maxZIndex > Z_CEILING ? { ...next, ...compactZ(next.windows) } : next;
}

/** The window that should be active: the highest visible one, or null. */
function topVisible(windows: WindowState[]): string | null {
  let top: WindowState | null = null;
  for (const w of windows) if (!w.isMinimized && (!top || w.zIndex > top.zIndex)) top = w;
  return top?.id ?? null;
}

/** Drop windows matching `gone`; if the active one went, promote the top visible survivor. */
function removeWindows(
  state: { windows: WindowState[]; activeWindowId: string | null },
  gone: (w: WindowState) => boolean
) {
  const windows = state.windows.filter(w => !gone(w));
  const activeGone = state.activeWindowId != null && !windows.some(w => w.id === state.activeWindowId);
  return { windows, activeWindowId: activeGone ? topVisible(windows) : state.activeWindowId };
}

function patchWindow(windows: WindowState[], id: string, patch: (w: WindowState) => Partial<WindowState>) {
  return windows.map(w => (w.id === id ? { ...w, ...patch(w) } : w));
}

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/**
 * Rebuild persisted windows from untrusted storage: unregistered or external
 * apps and duplicate ids / (app, windowKey) pairs are dropped, numbers are
 * made finite and clamped into the viewport, and focus goes to the top window.
 */
function sanitizeWindows(raw: unknown): Pick<WindowStore, 'windows' | 'maxZIndex' | 'activeWindowId'> {
  const vw = typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' && window.innerHeight ? window.innerHeight : 800;
  const ids = new Set<string>();
  const keys = new Set<string>();
  const windows: WindowState[] = [];
  for (const w of Array.isArray(raw) ? raw : []) {
    if (!isRecord(w) || typeof w.appId !== 'string') continue;
    const app = APPS_BY_ID[w.appId];
    if (!app || app.externalUrl) continue;
    const params = isRecord(w.params) ? w.params : undefined;
    const key = `${w.appId}\u0000${params?.windowKey == null ? '' : String(params.windowKey)}`;
    const id = typeof w.id === 'string' && w.id && !ids.has(w.id) ? w.id : nextWindowId();
    if (keys.has(key)) continue;
    keys.add(key);
    ids.add(id);
    const width = num(w.width, app.defaultWidth);
    const height = num(w.height, app.defaultHeight);
    windows.push({
      id,
      appId: w.appId,
      title: typeof w.title === 'string' ? w.title : app.name,
      x: Math.min(Math.max(num(w.x, 80), -width + 40), vw - 40),
      y: Math.min(Math.max(num(w.y, 50), 22), vh - 40),
      width,
      height,
      isMinimized: w.isMinimized === true,
      isMaximized: w.isMaximized === true,
      zIndex: num(w.zIndex, 0),
      params,
    });
  }
  // Re-rank on load: also heals visitors whose saved counter already
  // overflowed past the menu bar before compaction existed.
  const compacted = compactZ(windows);
  return { ...compacted, activeWindowId: topVisible(compacted.windows) };
}

let windowIdCounter = 0;
function nextWindowId(): string {
  windowIdCounter += 1;
  return `window-${Date.now().toString(36)}-${windowIdCounter}`;
}

export const useWindowStore = create<WindowStore>()(
  persist(
    (set, get) => ({
      windows: [],
      maxZIndex: 10,
      activeWindowId: null,
      launchTokens: {},

      openWindow: (appId, params) => {
        const app = APPS_BY_ID[appId];
        if (!app) return;

        if (app.externalUrl) {
          window.open(app.externalUrl, '_blank', 'noopener,noreferrer');
          return;
        }

        const { windows, maxZIndex } = get();
        // When params include a `windowKey`, allow multiple instances keyed by it
        // (e.g. one TextEdit window per post slug). Otherwise dedupe by appId.
        const windowKey = params?.windowKey;
        const existing =
          windowKey != null
            ? windows.find(w => w.appId === appId && w.params?.windowKey === windowKey)
            : windows.find(w => w.appId === appId && w.params?.windowKey == null);
        if (existing) {
          set(state => withCompactZ({
            maxZIndex: state.maxZIndex + 1,
            activeWindowId: existing.id,
            windows: state.windows.map(w =>
              w.id === existing.id
                ? {
                    ...w,
                    zIndex: state.maxZIndex + 1,
                    isMinimized: false,
                    // Overwrite params on re-open so the app re-applies the intent
                    // (e.g. double-clicking Trash on the desktop while Finder is open
                    // navigates the existing Finder window to the trash location).
                    params: params ?? w.params,
                  }
                : w
            ),
          }));
          return;
        }

        const vw = typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : 1280;
        const vh = typeof window !== 'undefined' && window.innerHeight ? window.innerHeight : 800;
        const rect = placeWindow(windows.length, app.defaultWidth, app.defaultHeight, vw, vh);
        const newWindow: WindowState = {
          id: nextWindowId(),
          appId,
          title: app.name,
          ...rect,
          isMinimized: false,
          isMaximized: false,
          zIndex: maxZIndex + 1,
          params,
        };
        set(state => withCompactZ({
          windows: [...state.windows, newWindow],
          maxZIndex: state.maxZIndex + 1,
          activeWindowId: newWindow.id,
          launchTokens: { ...state.launchTokens, [appId]: (state.launchTokens[appId] ?? 0) + 1 },
        }));
        playOpen();
      },

      closeWindow: (id) => {
        if (!get().windows.some(w => w.id === id)) return;
        set(state => removeWindows(state, w => w.id === id));
        playClose();
      },

      closeAllForApp: (appId) => {
        if (!get().windows.some(w => w.appId === appId)) return;
        set(state => removeWindows(state, w => w.appId === appId));
        playClose();
      },

      minimizeWindow: (id) => {
        const win = get().windows.find(w => w.id === id);
        let target: { x: number; y: number } | undefined;
        if (win && typeof document !== 'undefined') {
          const dockEl = document.querySelector(`[data-app-id="${win.appId}"]`);
          const rect = dockEl?.getBoundingClientRect();
          if (rect) target = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        }
        set(state => {
          const windows = patchWindow(state.windows, id, () => ({ isMinimized: true, minimizeTarget: target }));
          return {
            windows,
            activeWindowId: state.activeWindowId === id ? topVisible(windows) : state.activeWindowId,
          };
        });
      },

      maximizeWindow: (id) => {
        set(state => ({ windows: patchWindow(state.windows, id, w => ({ isMaximized: !w.isMaximized })) }));
      },

      focusWindow: (id) => {
        const { windows, activeWindowId, maxZIndex } = get();
        const win = windows.find(w => w.id === id);
        // Unknown ids (e.g. a window closed while ⌥Tab was open) must not become active.
        if (!win) return;
        if (activeWindowId === id && !win.isMinimized && win.zIndex === maxZIndex) return;
        set(state => withCompactZ({
          maxZIndex: state.maxZIndex + 1,
          activeWindowId: id,
          windows: patchWindow(state.windows, id, () => ({ zIndex: state.maxZIndex + 1, isMinimized: false })),
        }));
      },

      updateWindowPosition: (id, x, y) => {
        set(state => ({ windows: patchWindow(state.windows, id, () => ({ x, y })) }));
      },

      updateWindowSize: (id, width, height) => {
        set(state => ({ windows: patchWindow(state.windows, id, () => ({ width, height })) }));
      },

      setWindowTitle: (id, title) => {
        set(state => ({ windows: patchWindow(state.windows, id, () => ({ title })) }));
      },
    }),
    {
      name: 'os.akhileshw.xyz:windows:v1',
      storage: createJSONStorage(() => localStorage),
      // Persist the essentials only — drop the transient genie target
      // (recomputed on the next minimize) and launchTokens (only meaningful
      // for the dock-bounce animation, which we don't want to re-fire on reload).
      partialize: state => ({
        windows: state.windows.map(({ minimizeTarget: _t, ...rest }) => rest),
        maxZIndex: state.maxZIndex,
        activeWindowId: state.activeWindowId,
      }),
      merge: (persisted, current) => ({
        ...current,
        ...sanitizeWindows(isRecord(persisted) ? persisted.windows : undefined),
      }),
    }
  )
);
