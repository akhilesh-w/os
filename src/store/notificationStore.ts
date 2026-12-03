import { create } from 'zustand';

export interface NoticeAction {
  label: string;
  onSelect: () => void;
  /** Drawn as the default button (heavy outline), like a Mac OS alert's OK. */
  primary?: boolean;
}

export interface Notice {
  id: string;
  title: string;
  icon: string;
  heading: string;
  body: string;
  actions?: NoticeAction[];
}

interface NotificationStore {
  notices: Notice[];
  /** Shows a notice; re-posting an id replaces it in place. */
  notify: (notice: Notice) => void;
  dismiss: (id: string) => void;
}

const MAX_VISIBLE = 3;

export const useNotificationStore = create<NotificationStore>()(set => ({
  notices: [],
  notify: notice =>
    set(s => {
      const i = s.notices.findIndex(n => n.id === notice.id);
      if (i >= 0) return { notices: s.notices.map((n, j) => (j === i ? notice : n)) };
      return { notices: [...s.notices, notice].slice(-MAX_VISIBLE) };
    }),
  dismiss: id => set(s => ({ notices: s.notices.filter(n => n.id !== id) })),
}));
