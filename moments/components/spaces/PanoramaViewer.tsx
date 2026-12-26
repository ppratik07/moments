'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Maximize2, Minimize2, ZoomIn, ZoomOut, AlertCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { HotspotType } from '@/lib/spaces/api';
import 'pannellum/build/pannellum.css';
import './spaces.css';

export type View = { yaw: number; pitch: number };

export type ViewerPin = View & { id: string; type: HotspotType; title: string };

export type ViewerHandle = {
  getView: () => View;
  lookAt: (view: View) => void;
};

type Props = {
  src: string;
  width?: number | null;
  height?: number | null;
  initialView: View;
  pins: ViewerPin[];
  activeId?: string | null;
  onPinClick: (id: string) => void;
  /** When set, clicking or tapping the panorama reports that position. */
  onPick?: (view: View) => void;
  className?: string;
  /** Extra toolbar buttons, shown beside zoom and fullscreen. */
  toolbar?: React.ReactNode;
  /** Overlays. Rendered inside the fullscreen element so they stay visible. */
  children?: (container: HTMLElement | null) => React.ReactNode;
};

// Static, trusted markup for marker icons.
const ICONS: Record<HotspotType, string> = {
  text: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
  audio: '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
  video: '<path d="m6 3 14 9-14 9z"/>',
};

export const toolButtonClass =
  'inline-flex h-11 min-w-11 items-center justify-center gap-2 rounded-full bg-black/55 px-3 text-sm font-medium text-white backdrop-blur-md transition-colors hover:bg-black/75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fdba45] disabled:opacity-50';

function geometry(width?: number | null, height?: number | null) {
  if (!width || !height) return {};
  const ratio = width / height;
  if (ratio > 2.1) {
    const vaov = 360 / ratio;
    return { haov: 360, vaov, minPitch: -vaov / 2, maxPitch: vaov / 2 };
  }
  if (ratio < 1.9) return { haov: 180 * ratio, vaov: 180 };
  return {};
}

export const PanoramaViewer = forwardRef<ViewerHandle, Props>(function PanoramaViewer(
  { src, width, height, initialView, pins, activeId, onPinClick, onPick, className, toolbar, children },
  ref
) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const viewerRef = useRef<any>(null);
  const added = useRef<string[]>([]);
  const press = useRef<{ x: number; y: number; id: number } | null>(null);
  const initial = useRef(initialView);
  const clickRef = useRef(onPinClick);
  clickRef.current = onPinClick;

  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const [nativeFullscreen, setNativeFullscreen] = useState(false);
  // iPhone Safari has no element fullscreen, so fall back to covering the window.
  const [fallbackFullscreen, setFallbackFullscreen] = useState(false);
  const fullscreen = nativeFullscreen || fallbackFullscreen;

  useImperativeHandle(ref, () => ({
    getView: () => ({
      yaw: viewerRef.current?.getYaw() ?? 0,
      pitch: viewerRef.current?.getPitch() ?? 0,
    }),
    lookAt: ({ yaw, pitch }) => viewerRef.current?.lookAt(pitch, yaw, undefined, 800),
  }));

  useEffect(() => setContainer(wrapperRef.current), []);

  useEffect(() => {
    let cancelled = false;
    const mount = document.createElement('div');
    mount.style.cssText = 'position:absolute;inset:0';
    stageRef.current!.appendChild(mount);
    setStatus('loading');
    added.current = [];

    (async () => {
      try {
        await import('pannellum/build/pannellum.js');
        if (cancelled) return;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const viewer = (window as any).pannellum.viewer(mount, {
          type: 'equirectangular',
          panorama: src,
          autoLoad: true,
          showControls: false,
          compass: false,
          yaw: initial.current.yaw,
          pitch: initial.current.pitch,
          hfov: mount.clientWidth < 640 ? 80 : 100,
          minHfov: 40,
          maxHfov: 120,
          ...geometry(width, height),
        });
        viewerRef.current = viewer;
        viewer.on('load', () => !cancelled && setStatus('ready'));
        viewer.on('error', () => !cancelled && setStatus('error'));
      } catch {
        if (!cancelled) setStatus('error');
      }
    })();

    return () => {
      cancelled = true;
      try {
        viewerRef.current?.destroy();
      } catch {
        // Destroying a viewer that never finished loading can throw.
      }
      viewerRef.current = null;
      mount.remove();
    };
  }, [src, width, height, attempt]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (status !== 'ready' || !viewer) return;
    added.current.forEach((id) => viewer.removeHotSpot(id));
    added.current = pins.map((pin) => pin.id);
    pins.forEach((pin) => {
      viewer.addHotSpot({
        id: pin.id,
        yaw: pin.yaw,
        pitch: pin.pitch,
        cssClass: cn('space-pin', pin.id === activeId && 'space-pin--active'),
        createTooltipFunc: (element: HTMLElement) => {
          element.tabIndex = 0;
          element.setAttribute('role', 'button');
          element.setAttribute('aria-label', `Open memory: ${pin.title}`);
          const dot = document.createElement('span');
          dot.className = 'space-pin__dot';
          dot.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[pin.type]}</svg>`;
          const label = document.createElement('span');
          label.className = 'space-pin__label';
          label.textContent = pin.title;
          element.append(dot, label);
          element.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              clickRef.current(pin.id);
            }
          });
        },
        clickHandlerFunc: () => clickRef.current(pin.id),
      });
    });
  }, [pins, activeId, status]);

  useEffect(() => {
    const sync = () => setNativeFullscreen(document.fullscreenElement === wrapperRef.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  useEffect(() => {
    // Pannellum only re-measures itself on window resize.
    const timer = setTimeout(() => viewerRef.current?.resize(), 100);
    return () => clearTimeout(timer);
  }, [fullscreen]);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (fallbackFullscreen) setFallbackFullscreen(false);
    else if (wrapperRef.current?.requestFullscreen) {
      wrapperRef.current.requestFullscreen().catch(() => setFallbackFullscreen(true));
    } else setFallbackFullscreen(true);
  };

  const zoom = (delta: number) => viewerRef.current?.setHfov(viewerRef.current.getHfov() + delta);

  // A pick is a press and release in place; anything else is a drag or pinch.
  const onPointerDown = (e: React.PointerEvent) => {
    const onPin = (e.target as HTMLElement).closest('.space-pin');
    press.current =
      press.current || onPin || e.button !== 0 ? null : { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const start = press.current;
    press.current = null;
    if (!onPick || status !== 'ready' || start?.id !== e.pointerId) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) return;
    const [pitch, yaw] = viewerRef.current.mouseEventToCoords(e.nativeEvent);
    onPick({ yaw, pitch });
  };

  return (
    <div
      ref={wrapperRef}
      className={cn(
        'space-viewer relative overflow-hidden bg-[#0d1320]',
        className,
        fallbackFullscreen && 'fixed inset-0 z-[60] !h-[100dvh]'
      )}
    >
      <div
        ref={stageRef}
        className={cn('absolute inset-0', onPick && 'cursor-crosshair [&_.pnlm-dragfix]:cursor-crosshair')}
        style={{ touchAction: 'none' }}
        onPointerDownCapture={onPointerDown}
        onPointerUpCapture={onPointerUp}
        onPointerCancel={() => (press.current = null)}
      />

      {status === 'loading' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-white/80" role="status">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-white/25 border-t-white" />
          <p className="text-sm">Opening the memory space…</p>
        </div>
      )}
      {status === 'error' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-6 text-center text-white" role="alert">
          <AlertCircle className="h-8 w-8" aria-hidden />
          <p className="max-w-sm text-sm">
            This panorama could not be displayed. Your access may have expired, or this device may not support 3D
            graphics.
          </p>
          <div className="flex gap-3">
            <button type="button" className={toolButtonClass} onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </button>
            <button type="button" className={toolButtonClass} onClick={() => window.location.reload()}>
              Reload page
            </button>
          </div>
        </div>
      )}

      <div className="absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2">
        {toolbar}
        <button type="button" className={cn(toolButtonClass, 'hidden sm:inline-flex')} onClick={() => zoom(-10)} aria-label="Zoom in">
          <ZoomIn className="h-5 w-5" />
        </button>
        <button type="button" className={cn(toolButtonClass, 'hidden sm:inline-flex')} onClick={() => zoom(10)} aria-label="Zoom out">
          <ZoomOut className="h-5 w-5" />
        </button>
        <button
          type="button"
          className={toolButtonClass}
          onClick={toggleFullscreen}
          aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
        >
          {fullscreen ? <Minimize2 className="h-5 w-5" /> : <Maximize2 className="h-5 w-5" />}
        </button>
      </div>

      {children?.(container)}
    </div>
  );
});
