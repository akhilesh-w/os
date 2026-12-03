import { useWindowStore } from '../store/windowStore';
import { APPS } from '../apps/registry';
import DockIcon from './DockIcon';

export default function Dock() {
  const openWindow = useWindowStore(s => s.openWindow);
  // Minimized still counts as open — the app hasn't quit, its window is
  // just collapsed into the dock (clicking the icon restores it).
  const openApps = useWindowStore(s => ' ' + s.windows.map(w => w.appId).join(' ') + ' ');
  const isOpen = (appId: string) => openApps.includes(` ${appId} `);

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[9998]">
      <div className="dock-bar flex items-center gap-1 px-1 py-1">
        {APPS.filter(app => !app.hideFromDock).map(app => (
          <DockIcon
            key={app.id}
            appId={app.id}
            icon={app.icon}
            label={app.name}
            isOpen={isOpen(app.id)}
            onClick={() => openWindow(app.id)}
          />
        ))}
      </div>
    </div>
  );
}
