import { useNotificationStore, type Notice } from '../store/notificationStore';
import PixelIcon from './PixelIcon';

/**
 * Floating notices under the menu bar, top-right. Drawn as a Mac OS 8
 * "windoid" (small utility window) so every theme's window chrome applies.
 */
export default function Notifications() {
  const notices = useNotificationStore(s => s.notices);
  if (!notices.length) return null;
  return (
    <div className="notice-stack" role="status" aria-live="polite">
      {notices.map(n => (
        <NoticeCard key={n.id} notice={n} />
      ))}
    </div>
  );
}

function NoticeCard({ notice }: { notice: Notice }) {
  const dismiss = useNotificationStore(s => s.dismiss);
  const close = () => dismiss(notice.id);
  return (
    <div className="notice group/window window-shadow">
      <div className="notice-title title-pinstripe">
        <div className="window-controls">
          <button className="pixel-box" onClick={close} aria-label="Close" title="Close" />
        </div>
        <div className="absolute notice-title-text">{notice.title}</div>
      </div>
      <div className="notice-body">
        <PixelIcon name={notice.icon} size={32} style={{ flexShrink: 0 }} />
        <div style={{ minWidth: 0 }}>
          <div className="notice-heading">{notice.heading}</div>
          <div className="notice-text">{notice.body}</div>
          {notice.actions?.length ? (
            <div className="notice-actions">
              {notice.actions.map(a => (
                <button
                  key={a.label}
                  className={`notice-button chrome-outset${a.primary ? ' is-default' : ''}`}
                  onClick={() => {
                    close();
                    a.onSelect();
                  }}
                >
                  {a.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
