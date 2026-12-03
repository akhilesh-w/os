import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useWindowId } from '../components/Window';
import PixelIcon from '../components/PixelIcon';
import { useWindowStore } from '../store/windowStore';
import { useNotificationStore } from '../store/notificationStore';
import { usePhotosStore, photoNames, type PhotoMeta } from '../store/photosStore';
import { isEditable } from '../lib/isEditable';
import { playClick, playShutter } from '../lib/sounds';
import { EFFECTS, applyEffect, effectName, stripLayout, type EffectId } from '../lib/photoEffects';
import './PhotoBooth.css';

// Preview is deliberately low-res and scaled up with nearest-neighbour: the
// chunky QuickCam look is the point. Captures use the camera's real pixels.
const PREVIEW_W = 320;
const PREVIEW_H = 240;
const TILE_W = 128;
const TILE_H = 96;
const CAPTURE_MAX_W = 640;
const MAIN_FRAME_MS = 30;
const GRID_FRAME_MS = 80;
const STRIP_SHOTS = 4;
const STRIP_FRAME_W = 320;
const STRIP_FRAME_H = 240;

type CamError = 'denied' | 'notfound' | 'busy' | 'insecure' | 'unsupported' | 'other';
type Cam = { status: 'off' | 'starting' | 'live' } | { status: 'error'; kind: CamError };

const ERROR_TEXT: Record<CamError, { heading: string; body: string }> = {
  denied: {
    heading: 'Camera access was denied.',
    body: 'Photo Booth needs permission to use your camera. Allow camera access for this site in your browser, then click Try Again.',
  },
  notfound: {
    heading: 'No camera was found.',
    body: 'Connect a camera (or check that it is switched on), then click Try Again.',
  },
  busy: {
    heading: 'The camera is in use.',
    body: 'Another application may be using it. Quit that application, then click Try Again.',
  },
  insecure: {
    heading: 'The camera needs a secure connection.',
    body: 'Browsers only allow camera access on https:// pages. Open this site over a secure connection, then click Try Again.',
  },
  unsupported: {
    heading: 'This browser can’t use a camera.',
    body: 'Try a current version of Safari, Chrome, Firefox or Edge.',
  },
  other: {
    heading: 'The camera couldn’t be started.',
    body: 'Something went wrong while opening the camera. Click Try Again.',
  },
};

function classifyError(err: unknown): CamError {
  const name = err instanceof DOMException || err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') return 'denied';
  if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') return 'notfound';
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') return 'busy';
  return 'other';
}

function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach(t => t.stop());
}

/** Source rect that crops the video to the target aspect (centre crop, "cover"). */
function coverCrop(vw: number, vh: number, aspect: number) {
  if (vw / vh > aspect) {
    const sw = vh * aspect;
    return { sx: (vw - sw) / 2, sy: 0, sw, sh: vh };
  }
  const sh = vw / aspect;
  return { sx: 0, sy: (vh - sh) / 2, sw: vw, sh };
}

/** Draw the video mirrored (as the user sees themself) and centre-cropped into ctx's w×h. */
function drawMirrored(ctx: CanvasRenderingContext2D, video: HTMLVideoElement, w: number, h: number) {
  const { sx, sy, sw, sh } = coverCrop(video.videoWidth, video.videoHeight, w / h);
  ctx.setTransform(-1, 0, 0, 1, w, 0);
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, w, h);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

function ctx2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  return canvas.getContext('2d', { willReadFrequently: true });
}

function toJpeg(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise(resolve => canvas.toBlob(b => resolve(b), 'image/jpeg', 0.85));
}

function formatStripDate(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function composeStrip(frames: HTMLCanvasElement[], createdAt: number): HTMLCanvasElement | null {
  const layout = stripLayout(STRIP_FRAME_W, STRIP_FRAME_H, frames.length);
  const c = document.createElement('canvas');
  c.width = layout.width;
  c.height = layout.height;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  layout.frames.forEach((r, i) => {
    ctx.drawImage(frames[i], r.x, r.y, r.w, r.h);
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1;
    ctx.strokeRect(r.x - 0.5, r.y - 0.5, r.w + 1, r.h + 1);
  });
  ctx.fillStyle = '#000';
  ctx.font = `${Math.round(layout.footer * 0.32)}px "Pixelify Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`os.akhileshw.xyz  ·  ${formatStripDate(createdAt)}`, c.width / 2, c.height - layout.footer / 2);
  return c;
}

let warnedNotPersistent = false;

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

export default function PhotoBooth() {
  const windowId = useWindowId();
  const isMinimized = useWindowStore(s =>
    windowId ? s.windows.find(w => w.id === windowId)?.isMinimized === true : false
  );
  const params = useWindowStore(s => (windowId ? s.windows.find(w => w.id === windowId)?.params : undefined));
  const isActiveWindow = useWindowStore(s => s.activeWindowId != null && s.activeWindowId === windowId);

  const photos = usePhotosStore(s => s.photos);
  const ready = usePhotosStore(s => s.ready);
  const persistent = usePhotosStore(s => s.persistent);

  const [cam, setCam] = useState<Cam>({ status: 'off' });
  const [retry, setRetry] = useState(0);
  const [effect, setEffect] = useState<EffectId>('normal');
  const [showGrid, setShowGrid] = useState(false);
  const [mode, setMode] = useState<'single' | 'strip'>('single');
  const [viewing, setViewing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [shotLabel, setShotLabel] = useState<string | null>(null);
  const [flash, setFlash] = useState<0 | 1 | 2>(0);
  const [urls, setUrls] = useState<ReadonlyMap<string, string>>(() => new Map());

  const videoRef = useRef<HTMLVideoElement>(null);
  const mainRef = useRef<HTMLCanvasElement>(null);
  const tileRefs = useRef<Array<HTMLCanvasElement | null>>([]);
  const runRef = useRef(0);
  const rootRef = useRef<HTMLDivElement>(null);

  const cameraWanted = !isMinimized;
  const live = cam.status === 'live';

  useEffect(() => {
    usePhotosStore.getState().hydrate();
  }, []);

  useEffect(() => {
    if (ready && !persistent && !warnedNotPersistent) {
      warnedNotPersistent = true;
      useNotificationStore.getState().notify({
        id: 'photo-booth-storage',
        title: 'Photo Booth',
        icon: 'photobooth',
        heading: 'Pictures won’t be kept.',
        body: 'This browser isn’t letting Photo Booth save to disk (a private window?). Your pictures will last until you close this page.',
      });
    }
  }, [ready, persistent]);

  // ── Camera: on while the window is open and not minimized ──────────────
  useEffect(() => {
    if (!cameraWanted) {
      setCam({ status: 'off' });
      return;
    }
    if (typeof window === 'undefined' || !window.isSecureContext) {
      setCam({ status: 'error', kind: 'insecure' });
      return;
    }
    const md = 'mediaDevices' in navigator ? navigator.mediaDevices : undefined;
    if (!md || typeof md.getUserMedia !== 'function') {
      setCam({ status: 'error', kind: 'unsupported' });
      return;
    }
    let cancelled = false;
    let stream: MediaStream | null = null;
    setCam({ status: 'starting' });
    md.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false,
    })
      .then(s => {
        if (cancelled) {
          stopStream(s);
          return;
        }
        stream = s;
        const v = videoRef.current;
        if (!v) return;
        v.srcObject = s;
        const onReady = () => {
          if (!cancelled) setCam({ status: 'live' });
        };
        if (v.readyState >= 2) onReady();
        else v.addEventListener('loadeddata', onReady, { once: true });
        v.play().catch(() => {});
      })
      .catch(err => {
        if (!cancelled) setCam({ status: 'error', kind: classifyError(err) });
      });
    return () => {
      cancelled = true;
      stopStream(stream);
      const v = videoRef.current;
      if (v) v.srcObject = null;
      // Abandon any countdown/strip in flight.
      runRef.current += 1;
      setBusy(false);
      setCountdown(null);
      setShotLabel(null);
    };
  }, [cameraWanted, retry]);

  // ── Render loop: main preview or the 3×3 effects grid ─────────────────
  useEffect(() => {
    if (!live || viewing || !cameraWanted) return;
    const video = videoRef.current;
    if (!video) return;
    let raf = 0;
    let last = 0;

    if (showGrid) {
      const src = document.createElement('canvas');
      src.width = TILE_W;
      src.height = TILE_H;
      const sctx = ctx2d(src);
      const tileImgs = EFFECTS.map(() => new ImageData(TILE_W, TILE_H));
      const loop = (t: number) => {
        raf = requestAnimationFrame(loop);
        if (t - last < GRID_FRAME_MS || video.readyState < 2 || !sctx) return;
        last = t;
        drawMirrored(sctx, video, TILE_W, TILE_H);
        const frame = sctx.getImageData(0, 0, TILE_W, TILE_H);
        EFFECTS.forEach((e, i) => {
          const canvas = tileRefs.current[i];
          const tctx = canvas?.getContext('2d');
          if (!tctx) return;
          const img = tileImgs[i];
          img.data.set(frame.data);
          applyEffect(e.id, img);
          tctx.putImageData(img, 0, 0);
        });
      };
      raf = requestAnimationFrame(loop);
    } else {
      const canvas = mainRef.current;
      const ctx = canvas ? ctx2d(canvas) : null;
      if (!ctx) return;
      const loop = (t: number) => {
        raf = requestAnimationFrame(loop);
        if (t - last < MAIN_FRAME_MS || video.readyState < 2) return;
        last = t;
        drawMirrored(ctx, video, PREVIEW_W, PREVIEW_H);
        if (effect !== 'normal') {
          const img = ctx.getImageData(0, 0, PREVIEW_W, PREVIEW_H);
          applyEffect(effect, img);
          ctx.putImageData(img, 0, 0);
        }
      };
      raf = requestAnimationFrame(loop);
    }
    return () => cancelAnimationFrame(raf);
  }, [live, viewing, cameraWanted, showGrid, effect]);

  // ── Thumbnails: one object URL per stored photo ─────────────────────────
  useEffect(() => {
    let cancelled = false;
    const ids = new Set(photos.map(p => p.id));
    setUrls(prev => {
      let changed = false;
      const next = new Map(prev);
      for (const [id, url] of prev) {
        if (!ids.has(id)) {
          URL.revokeObjectURL(url);
          next.delete(id);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    const missing = photos.filter(p => !urls.has(p.id));
    if (missing.length) {
      Promise.all(missing.map(async p => [p.id, await usePhotosStore.getState().getBlob(p.id)] as const)).then(found => {
        if (cancelled) return;
        setUrls(prev => {
          const next = new Map(prev);
          for (const [id, blob] of found) if (blob && !next.has(id)) next.set(id, URL.createObjectURL(blob));
          return next;
        });
      });
    }
    return () => {
      cancelled = true;
    };
    // `urls` is read only to skip work; depending on it would loop.
  }, [photos]);

  const urlsRef = useRef(urls);
  urlsRef.current = urls;
  useEffect(() => () => urlsRef.current.forEach(u => URL.revokeObjectURL(u)), []);

  // Finder → Pictures double-click arrives as { photoId }.
  const appliedParams = useRef<unknown>(null);
  useEffect(() => {
    if (!ready || params === appliedParams.current) return;
    appliedParams.current = params;
    const id = params?.photoId;
    if (typeof id === 'string' && usePhotosStore.getState().photos.some(p => p.id === id)) {
      setShowGrid(false);
      setViewing(id);
    }
  }, [params, ready]);

  // A photo deleted elsewhere (another tab, Finder) closes the review.
  useEffect(() => {
    if (viewing && ready && !photos.some(p => p.id === viewing)) setViewing(null);
  }, [photos, viewing, ready]);

  // ── Capture ────────────────────────────────────────────────────────────
  const captureFrame = useCallback((fx: EffectId): HTMLCanvasElement | null => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || !video.videoWidth) return null;
    const { sw } = coverCrop(video.videoWidth, video.videoHeight, 4 / 3);
    const w = Math.max(1, Math.min(CAPTURE_MAX_W, Math.round(sw)));
    const h = Math.max(1, Math.round((w * 3) / 4));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = ctx2d(c);
    if (!ctx) return null;
    drawMirrored(ctx, video, w, h);
    if (fx !== 'normal') {
      const img = ctx.getImageData(0, 0, w, h);
      applyEffect(fx, img);
      ctx.putImageData(img, 0, 0);
    }
    return c;
  }, []);

  const fireFlash = useCallback(() => {
    setFlash(1);
    setTimeout(() => setFlash(2), 110);
    setTimeout(() => setFlash(0), 220);
  }, []);

  const shoot = useCallback(async () => {
    if (busy || !live) return;
    const run = ++runRef.current;
    const alive = () => runRef.current === run;
    const fx = effect;
    const shots = mode === 'strip' ? STRIP_SHOTS : 1;
    const add = usePhotosStore.getState().add;
    setBusy(true);
    setShowGrid(false);
    setViewing(null);
    try {
      for (const n of [3, 2, 1]) {
        setCountdown(n);
        playClick();
        await sleep(800);
        if (!alive()) return;
      }
      setCountdown(null);
      const frames: HTMLCanvasElement[] = [];
      for (let i = 0; i < shots; i++) {
        if (i > 0) {
          await sleep(1000);
          if (!alive()) return;
        }
        if (shots > 1) setShotLabel(`${i + 1} of ${shots}`);
        const c = captureFrame(fx);
        if (!c) break;
        fireFlash();
        playShutter();
        frames.push(c);
        const blob = await toJpeg(c);
        if (blob) await add(blob, { effect: fx, kind: 'photo' });
      }
      if (shots > 1 && frames.length === shots && alive()) {
        const createdAt = Date.now();
        const strip = composeStrip(frames, createdAt);
        const blob = strip ? await toJpeg(strip) : null;
        if (blob) await add(blob, { effect: fx, kind: 'strip', createdAt });
      }
    } finally {
      if (alive()) {
        setBusy(false);
        setCountdown(null);
        setShotLabel(null);
      }
    }
  }, [busy, live, effect, mode, captureFrame, fireFlash]);

  const names = useMemo(() => photoNames(photos), [photos]);
  const newestFirst = useMemo(() => [...photos].reverse(), [photos]);
  const viewingMeta = viewing ? photos.find(p => p.id === viewing) : undefined;

  const download = useCallback(
    (m: PhotoMeta) => {
      const url = urls.get(m.id);
      if (!url) return;
      const a = document.createElement('a');
      a.href = url;
      a.download = `${names.get(m.id) ?? 'Photo'}.jpg`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    },
    [urls, names]
  );

  const remove = useCallback((m: PhotoMeta) => {
    setViewing(null);
    usePhotosStore.getState().remove(m.id);
  }, []);

  const step = useCallback(
    (dir: 1 | -1) => {
      if (!viewing) return;
      const i = newestFirst.findIndex(p => p.id === viewing);
      const next = newestFirst[i + dir];
      if (next) setViewing(next.id);
    },
    [viewing, newestFirst]
  );

  // ── Keyboard: Space/Enter shoots, Escape backs out, arrows browse ───────
  useEffect(() => {
    if (!isActiveWindow) return;
    const onKey = (e: KeyboardEvent) => {
      if (isEditable(e.target)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // A Tab-focused button of ours handles its own Space/Enter; focus left
      // on anything else (e.g. the dock icon that opened us) must not.
      const onButton = e.target instanceof HTMLButtonElement && !!rootRef.current?.contains(e.target);
      const k = e.key;
      if ((k === ' ' || k === 'Enter') && !onButton) {
        if (viewing) setViewing(null);
        else shoot();
        e.preventDefault();
      } else if (k === 'Escape') {
        if (viewing) setViewing(null);
        else if (showGrid) setShowGrid(false);
        else return;
        e.preventDefault();
      } else if (viewing && (k === 'ArrowLeft' || k === 'ArrowRight')) {
        step(k === 'ArrowLeft' ? -1 : 1);
        e.preventDefault();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isActiveWindow, viewing, showGrid, shoot, step]);

  // ── Render ─────────────────────────────────────────────────────────────
  const showLive = !viewingMeta;
  const camError = cam.status === 'error' ? ERROR_TEXT[cam.kind] : null;

  return (
    <div className="pb" ref={rootRef}>
      <div className="pb-stage chrome-inset">
        <video ref={videoRef} className="pb-video" muted playsInline aria-hidden="true" />

        {viewingMeta ? (
          <img className="pb-review" src={urls.get(viewingMeta.id)} alt={names.get(viewingMeta.id) ?? 'Photo'} />
        ) : showGrid && live ? (
          <div className="pb-grid" role="listbox" aria-label="Effects">
            {EFFECTS.map((e, i) => (
              <button
                key={e.id}
                className={`pb-tile${e.id === effect ? ' is-selected' : ''}`}
                role="option"
                aria-selected={e.id === effect}
                onMouseDown={ev => ev.preventDefault()}
                onClick={() => {
                  playClick();
                  setEffect(e.id);
                  setShowGrid(false);
                }}
              >
                <canvas
                  ref={el => {
                    tileRefs.current[i] = el;
                  }}
                  width={TILE_W}
                  height={TILE_H}
                />
                <span className="pb-tile-label">{e.name}</span>
              </button>
            ))}
          </div>
        ) : (
          <canvas
            ref={mainRef}
            className="pb-main"
            width={PREVIEW_W}
            height={PREVIEW_H}
            style={{ visibility: live ? 'visible' : 'hidden' }}
            aria-label="Camera preview"
          />
        )}

        {showLive && cam.status === 'starting' && <div className="pb-message">Starting camera…</div>}
        {showLive && camError && (
          <div className="pb-alert" role="alert">
            <PixelIcon name="photobooth" size={32} style={{ flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <div className="pb-alert-heading">{camError.heading}</div>
              <div className="pb-alert-text">{camError.body}</div>
              <div className="pb-alert-actions">
                <PlatButton isDefault onClick={() => setRetry(r => r + 1)}>
                  Try Again
                </PlatButton>
              </div>
            </div>
          </div>
        )}

        {countdown != null && <div className="pb-count">{countdown}</div>}
        {shotLabel && <div className="pb-badge">{shotLabel}</div>}
        {flash !== 0 && <div className={`pb-flash${flash === 2 ? ' is-half' : ''}`} />}
      </div>

      <div className="pb-controls">
        {viewingMeta ? (
          <>
            <div className="pb-controls-left">
              <PlatButton onClick={() => setViewing(null)}>Back</PlatButton>
            </div>
            <div className="pb-controls-center">
              <span className="pb-effect-name">
                {names.get(viewingMeta.id)}
                {viewingMeta.effect !== 'normal' ? ` · ${effectName(viewingMeta.effect)}` : ''}
              </span>
            </div>
            <div className="pb-controls-right">
              <PlatButton onClick={() => download(viewingMeta)}>Download</PlatButton>
              <PlatButton onClick={() => remove(viewingMeta)}>Delete</PlatButton>
            </div>
          </>
        ) : (
          <>
            <div className="pb-controls-left">
              <PlatButton
                on={showGrid}
                disabled={!live || busy}
                onClick={() => setShowGrid(g => !g)}
                title="Show live previews of every effect"
              >
                Effects
              </PlatButton>
              <span className="pb-effect-name">{effectName(effect)}</span>
            </div>
            <div className="pb-controls-center">
              <PlatButton
                isDefault
                className="pb-shutter"
                disabled={!live || busy}
                onClick={shoot}
                title="Take a picture (Space)"
              >
                <PixelIcon name="photobooth" size={16} />
                {mode === 'strip' ? 'Take 4' : 'Take Photo'}
              </PlatButton>
            </div>
            <div className="pb-controls-right">
              <div className="pb-seg" role="radiogroup" aria-label="Shots">
                <PlatButton on={mode === 'single'} disabled={busy} onClick={() => setMode('single')} role="radio" aria-checked={mode === 'single'}>
                  Single
                </PlatButton>
                <PlatButton on={mode === 'strip'} disabled={busy} onClick={() => setMode('strip')} role="radio" aria-checked={mode === 'strip'}>
                  4-Up
                </PlatButton>
              </div>
            </div>
          </>
        )}
      </div>

      <div className="pb-tray chrome-inset" aria-label="Pictures">
        {newestFirst.length === 0 ? (
          <div className="pb-tray-empty">{ready ? 'Pictures you take will appear here.' : 'Loading pictures…'}</div>
        ) : (
          newestFirst.map(p => (
            <button
              key={p.id}
              className={`pb-thumb${p.id === viewing ? ' is-selected' : ''}`}
              title={names.get(p.id)}
              onMouseDown={e => e.preventDefault()}
              onClick={() => {
                setShowGrid(false);
                setViewing(v => (v === p.id ? null : p.id));
              }}
            >
              {urls.get(p.id) ? <img src={urls.get(p.id)} alt={names.get(p.id)} draggable={false} /> : <span style={{ display: 'block', width: 66 }} />}
            </button>
          ))
        )}
      </div>
    </div>
  );
}

/**
 * Platinum push button. Draws its own pressed bevel, and never takes focus on
 * click so Space/Enter keep meaning "take a picture" (Mac OS buttons didn't
 * hold keyboard focus either). Tab focus still works.
 */
function PlatButton({
  children,
  onClick,
  disabled,
  isDefault,
  on,
  className,
  title,
  role,
  'aria-checked': ariaChecked,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  isDefault?: boolean;
  on?: boolean;
  className?: string;
  title?: string;
  role?: string;
  'aria-checked'?: boolean;
}) {
  const [pressed, setPressed] = useState(false);
  const sunk = pressed || on;
  return (
    <button
      type="button"
      className={`pb-btn ${sunk ? 'chrome-inset' : 'chrome-outset'}${isDefault ? ' is-default' : ''}${className ? ` ${className}` : ''}`}
      disabled={disabled}
      title={title}
      role={role}
      aria-checked={ariaChecked}
      aria-pressed={role ? undefined : on}
      onMouseDown={e => e.preventDefault()}
      onPointerDown={() => !disabled && setPressed(true)}
      onPointerUp={() => setPressed(false)}
      onPointerLeave={() => setPressed(false)}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
