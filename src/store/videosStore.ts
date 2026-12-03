import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isRecord, sanitizedMerge } from '../lib/safe';

export interface Video {
  /** YouTube video id (the 11-char code). */
  id: string;
  title: string;
  artist?: string;
}

/**
 * Starter library — the videos from akhileshw.xyz's Logs page (the "Video"
 * category in src/app/logs/data.ts over there). Playback happens inside
 * YouTube's own player, so YouTube carries the content licensing; we never
 * host or proxy the media.
 */
export const DEFAULT_VIDEOS: Video[] = [
  { id: '-jCQerxzF48', title: 'Do It Anyway', artist: 'Casey Neistat' },
  { id: 'StMltAX0mp0', title: 'Do Hard Things', artist: 'Casey Neistat' },
  { id: 'wupToqz1e2g', title: 'The Pale Blue Dot', artist: 'Carl Sagan' },
  { id: 'jG7dSXcfVqE', title: "Do What You Can't", artist: 'Casey Neistat' },
];

/** Extract a YouTube video id from any of the usual URL shapes (or a raw id). */
export function parseYouTubeId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    if (url.hostname === 'youtu.be') {
      const id = url.pathname.slice(1).split('/')[0];
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (url.hostname.endsWith('youtube.com')) {
      const v = url.searchParams.get('v');
      if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
      const m = url.pathname.match(/^\/(embed|shorts|live)\/([A-Za-z0-9_-]{11})/);
      if (m) return m[2];
    }
  } catch {}
  return null;
}

interface VideosStore {
  videos: Video[];
  currentIndex: number;
  shuffle: boolean;
  repeat: boolean;
  addVideo: (video: Video) => void;
  removeVideo: (id: string) => void;
  setCurrentIndex: (i: number) => void;
  toggleShuffle: () => void;
  toggleRepeat: () => void;
  resetLibrary: () => void;
}

export const useVideosStore = create<VideosStore>()(
  persist(
    set => ({
      videos: DEFAULT_VIDEOS,
      currentIndex: 0,
      shuffle: false,
      repeat: true,
      addVideo: video =>
        set(s => {
          const existing = s.videos.findIndex(v => v.id === video.id);
          if (existing >= 0) return { currentIndex: existing };
          return { videos: [...s.videos, video], currentIndex: s.videos.length };
        }),
      removeVideo: id =>
        set(s => {
          const idx = s.videos.findIndex(v => v.id === id);
          if (idx < 0) return s;
          const videos = s.videos.filter(v => v.id !== id);
          let currentIndex = s.currentIndex;
          if (idx < currentIndex) currentIndex -= 1;
          currentIndex = Math.max(0, Math.min(currentIndex, videos.length - 1));
          return { videos, currentIndex };
        }),
      setCurrentIndex: i =>
        set(s => ({ currentIndex: Math.max(0, Math.min(i, s.videos.length - 1)) })),
      toggleShuffle: () => set(s => ({ shuffle: !s.shuffle })),
      toggleRepeat: () => set(s => ({ repeat: !s.repeat })),
      resetLibrary: () => set({ videos: DEFAULT_VIDEOS, currentIndex: 0 }),
    }),
    // v2: default library swapped from Apple-history to akhileshw.xyz's
    // Logs videos — the key bump drops any persisted v1 library so the new
    // defaults actually appear for returning visitors.
    {
      name: 'os.akhileshw.xyz:videos:v2',
      merge: sanitizedMerge<VideosStore>(p => {
        const seen = new Set<string>();
        const videos: Video[] = [];
        for (const v of Array.isArray(p.videos) ? p.videos : []) {
          if (!isRecord(v) || typeof v.id !== 'string' || typeof v.title !== 'string' || seen.has(v.id)) continue;
          seen.add(v.id);
          videos.push({ id: v.id, title: v.title, ...(typeof v.artist === 'string' ? { artist: v.artist } : {}) });
        }
        const list = Array.isArray(p.videos) ? videos : DEFAULT_VIDEOS;
        const i = Number.isInteger(p.currentIndex) ? (p.currentIndex as number) : 0;
        return {
          videos: list,
          currentIndex: Math.max(0, Math.min(i, list.length - 1)),
          ...(typeof p.shuffle === 'boolean' ? { shuffle: p.shuffle } : {}),
          ...(typeof p.repeat === 'boolean' ? { repeat: p.repeat } : {}),
        };
      }),
    }
  )
);

export { nextIndex } from '../lib/playlist';
