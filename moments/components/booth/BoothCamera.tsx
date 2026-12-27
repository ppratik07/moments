'use client';

import { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, SwitchCamera } from 'lucide-react';
import { toast } from 'sonner';
import { fileToSquare, toSquare } from '@/lib/booth/render';
import { primaryButton, secondaryButton } from './styles';

type Props = { onPhoto: (photo: HTMLCanvasElement) => void };
type Status = 'starting' | 'live' | 'unavailable';

export function BoothCamera({ onPhoto }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [status, setStatus] = useState<Status>('starting');
  const [canFlip, setCanFlip] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    const video = videoRef.current;
    setStatus('starting');

    (async () => {
      try {
        // Missing on plain http; rejected when the guest declines.
        const opened = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1440 } },
        });
        if (stopped || !video) {
          opened.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = opened;
        video.srcObject = opened;
        await video.play();
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (stopped) return;
        setCanFlip(devices.filter((d) => d.kind === 'videoinput').length > 1);
        setStatus('live');
      } catch {
        if (!stopped) setStatus('unavailable');
      }
    })();

    return () => {
      stopped = true;
      stream?.getTracks().forEach((track) => track.stop());
      if (video) video.srcObject = null;
    };
  }, [facing]);

  useEffect(() => {
    if (!countdown) return;
    const timer = setTimeout(() => {
      if (countdown > 1) {
        setCountdown(countdown - 1);
        return;
      }
      setCountdown(0);
      const video = videoRef.current;
      try {
        // Not mirrored like the live view, so signs and shirts read correctly.
        if (video) onPhoto(toSquare(video, video.videoWidth, video.videoHeight));
      } catch (err) {
        toast.error((err as Error).message);
      }
    }, 1000);
    return () => clearTimeout(timer);
  }, [countdown, onPhoto]);

  const choose = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setOpening(true);
    try {
      onPhoto(await fileToSquare(file));
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOpening(false);
    }
  };

  const busy = countdown > 0 || opening;
  const picker = (text: string, icon: React.ReactNode, className: string, capture?: 'user') => (
    <label
      className={`${className} cursor-pointer focus-within:ring-2 focus-within:ring-[var(--color-primary)] ${busy ? 'pointer-events-none opacity-60' : ''}`}
    >
      {icon}
      {text}
      <input type="file" accept="image/*" capture={capture} disabled={busy} onChange={choose} className="sr-only" />
    </label>
  );

  return (
    <div>
      <div className="relative aspect-square w-full overflow-hidden rounded-2xl bg-[#1c1715]">
        <video
          ref={videoRef}
          muted
          playsInline
          aria-label="Camera preview"
          className={`h-full w-full object-cover ${facing === 'user' ? '-scale-x-100' : ''} ${status === 'live' ? '' : 'invisible'}`}
        />
        {status !== 'live' && (
          <p role="status" className="absolute inset-0 flex items-center justify-center p-8 text-center text-white">
            {status === 'starting'
              ? 'Starting your camera. Allow access if your browser asks.'
              : 'We can’t reach your camera here. Use the buttons below, or allow camera access in your browser settings and reload.'}
          </p>
        )}
        {countdown > 0 && (
          <p
            aria-live="assertive"
            className="absolute inset-0 flex items-center justify-center bg-black/25 text-[7rem] font-semibold leading-none text-white"
          >
            {countdown}
          </p>
        )}
      </div>

      <div className="mt-4 flex flex-wrap justify-center gap-3">
        {status === 'unavailable' ? (
          picker('Open camera', <Camera className="h-5 w-5" aria-hidden />, primaryButton, 'user')
        ) : (
          <button type="button" className={primaryButton} disabled={status !== 'live' || busy} onClick={() => setCountdown(3)}>
            <Camera className="h-5 w-5" aria-hidden />
            Take photo
          </button>
        )}
        {status === 'live' && canFlip && (
          <button
            type="button"
            className={secondaryButton}
            disabled={busy}
            onClick={() => setFacing(facing === 'user' ? 'environment' : 'user')}
          >
            <SwitchCamera className="h-5 w-5" aria-hidden />
            Flip
          </button>
        )}
        {picker(opening ? 'Opening…' : 'Choose a photo', <ImagePlus className="h-5 w-5" aria-hidden />, secondaryButton)}
      </div>
    </div>
  );
}
