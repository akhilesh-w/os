import { lazy } from 'react';
import type { AppDefinition } from '../types';
import { indexById } from '../lib/safe';

// Every app is a lazy chunk so the initial bundle carries only the shell
// (window chrome, dock, menu bar). TextEdit pulls react-markdown, the heaviest
// chunk, so it is only fetched on hover/open rather than idle-preloaded.
const LOADERS = {
  finder: () => import('./Finder'),
  terminal: () => import('./Terminal'),
  about: () => import('./About'),
  music: () => import('./Music'),
  controls: () => import('./ControlPanels'),
  launcher: () => import('./Launcher'),
  'text-edit': () => import('./TextEdit'),
  readme: () => import('./Readme'),
  calculator: () => import('./Calculator'),
  'internet-explorer': () => import('./InternetExplorer'),
  stickies: () => import('./Stickies'),
  videos: () => import('./Videos'),
  books: () => import('./Books'),
  'photo-booth': () => import('./PhotoBooth'),
};
type LoadableId = keyof typeof LOADERS;
const IDLE_SKIP = new Set<string>(['text-edit']);

const Finder = lazy(LOADERS.finder);
const Terminal = lazy(LOADERS.terminal);
const About = lazy(LOADERS.about);
const Music = lazy(LOADERS.music);
const ControlPanels = lazy(LOADERS.controls);
const Launcher = lazy(LOADERS.launcher);
const TextEdit = lazy(LOADERS['text-edit']);
const Readme = lazy(LOADERS.readme);
const Calculator = lazy(LOADERS.calculator);
const InternetExplorer = lazy(LOADERS['internet-explorer']);
const Stickies = lazy(LOADERS.stickies);
const Videos = lazy(LOADERS.videos);
const Books = lazy(LOADERS.books);
const PhotoBooth = lazy(LOADERS['photo-booth']);

/** Warm an app's chunk so its first open doesn't flash a blank window. Safe to call repeatedly. */
export function preloadApp(id: string): void {
  if (id in LOADERS) LOADERS[id as LoadableId]().catch(() => {});
}

export function preloadAppsWhenIdle(): void {
  const run = () => {
    for (const id of Object.keys(LOADERS)) if (!IDLE_SKIP.has(id)) preloadApp(id);
  };
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 4000 });
  else setTimeout(run, 2000);
}

export const APPS: AppDefinition[] = [
  { id: 'launcher', name: 'Launcher', icon: 'launcher', component: Launcher, defaultWidth: 420, defaultHeight: 320, hideFromLauncher: true },
  { id: 'finder', name: 'Finder', icon: 'finder', component: Finder, defaultWidth: 620, defaultHeight: 420 },
  { id: 'internet-explorer', name: 'Internet Explorer', icon: 'browser', component: InternetExplorer, defaultWidth: 720, defaultHeight: 520 },
  { id: 'terminal', name: 'Terminal', icon: 'terminal', component: Terminal, defaultWidth: 640, defaultHeight: 420 },
  { id: 'about', name: 'About This Macintosh', icon: 'about', component: About, defaultWidth: 460, defaultHeight: 320, hideFromDock: true },
  { id: 'readme', name: 'README', icon: 'document', component: Readme, defaultWidth: 380, defaultHeight: 440, hideFromDock: true },
  { id: 'music', name: 'iPod', icon: 'music', component: Music, defaultWidth: 300, defaultHeight: 460 },
  { id: 'videos', name: 'Videos', icon: 'video', component: Videos, defaultWidth: 600, defaultHeight: 440 },
  { id: 'books', name: 'Books', icon: 'books', component: Books, defaultWidth: 660, defaultHeight: 480 },
  { id: 'photo-booth', name: 'Photo Booth', icon: 'photobooth', component: PhotoBooth, defaultWidth: 560, defaultHeight: 500 },
  { id: 'controls', name: 'Control Panels', icon: 'controls', component: ControlPanels, defaultWidth: 520, defaultHeight: 380 },
  { id: 'calculator', name: 'Calculator', icon: 'calculator', component: Calculator, defaultWidth: 220, defaultHeight: 280, hideFromDock: true },
  { id: 'stickies', name: 'Stickies', icon: 'sticky', component: Stickies, defaultWidth: 240, defaultHeight: 220, hideFromDock: true },
  { id: 'text-edit', name: 'TextEdit', icon: 'document', component: TextEdit, defaultWidth: 520, defaultHeight: 540, hideFromDock: true },
  { id: 'github', name: 'GitHub', icon: 'github', externalUrl: 'https://github.com/akhilesh-w', defaultWidth: 0, defaultHeight: 0 },
];

export const APPS_BY_ID: Record<string, AppDefinition> = indexById(APPS);
