import { useNotificationStore } from '../store/notificationStore';
import { useWindowStore } from '../store/windowStore';

const SEEN_KEY = 'os.akhileshw.xyz:welcomed:v1';

/** First visit only: a notice saying whose computer this is and where to start. */
export function welcomeFirstVisit(): void {
  try {
    if (localStorage.getItem(SEEN_KEY)) return;
    localStorage.setItem(SEEN_KEY, '1');
  } catch {
    return;
  }
  const open = useWindowStore.getState().openWindow;
  useNotificationStore.getState().notify({
    id: 'welcome',
    title: 'Welcome',
    icon: 'finder',
    heading: "Hi, I'm Akhilesh.",
    body: 'Coder, storyteller, explorer of ideas. This is my corner of the web, dressed up as a late-90s Macintosh — open anything.',
    actions: [
      { label: 'Projects', primary: true, onSelect: () => open('finder', { locationId: 'projects' }) },
      { label: 'Writing', onSelect: () => open('finder', { locationId: 'documents' }) },
      { label: 'About Me', onSelect: () => open('readme') },
    ],
  });
}
