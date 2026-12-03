import { useEffect } from 'react';
import MenuBar from './components/MenuBar';
import Desktop from './components/Desktop';
import Dock from './components/Dock';
import Spotlight from './components/Spotlight';
import AppSwitcher from './components/AppSwitcher';
import Notifications from './components/Notifications';
import { welcomeFirstVisit } from './lib/welcome';
import { useThemeStore } from './store/themeStore';
import { useSpotlightStore } from './store/spotlightStore';
import { preloadAppsWhenIdle } from './apps/registry';
import { isEditable } from './lib/isEditable';

export default function App() {
  const themeId = useThemeStore(s => s.currentId);
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', themeId);
  }, [themeId]);

  useEffect(preloadAppsWhenIdle, []);
  useEffect(() => {
    const t = window.setTimeout(welcomeFirstVisit, 700);
    return () => window.clearTimeout(t);
  }, []);

  // Global shortcut for Spotlight: ⌘K and ⌘Space toggle it. We intentionally
  // do NOT intercept these inside text inputs (so typing in TextEdit / Finder
  // search etc. is untouched).
  const toggleSpotlight = useSpotlightStore(s => s.toggle);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const editingText = isEditable(e.target);
      const cmd = e.metaKey || e.ctrlKey;
      if (cmd && !e.shiftKey && !e.altKey && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        toggleSpotlight();
      } else if (cmd && e.code === 'Space' && !editingText) {
        e.preventDefault();
        toggleSpotlight();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleSpotlight]);

  return (
    <div className="w-screen h-screen overflow-hidden select-none" style={{ height: '100dvh' }}>
      <MenuBar />
      <Desktop />
      <Dock />
      <AppSwitcher />
      <Notifications />
      <Spotlight />
    </div>
  );
}
