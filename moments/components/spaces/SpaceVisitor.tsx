'use client';

import { useMemo, useRef, useState } from 'react';
import { List } from 'lucide-react';
import { mediaUrl, type Space } from '@/lib/spaces/api';
import { MemoryLaneLogo } from '@/components/brand/MemoryLaneLogo';
import { PanoramaViewer, toolButtonClass, type ViewerHandle } from './PanoramaViewer';
import { SidePanel } from './SidePanel';
import { MemoryContent, TYPE_LABELS } from './MemoryContent';
import { MemoryList } from './MemoryList';

export function SpaceVisitor({ space, session }: { space: Space; session: string }) {
  const viewer = useRef<ViewerHandle>(null);
  const [entered, setEntered] = useState(false);
  const [panel, setPanel] = useState<string | 'list' | null>(null);
  const active = space.hotspots.find((h) => h.id === panel);
  const pins = useMemo(
    () => space.hotspots.map(({ id, type, title, yaw, pitch }) => ({ id, type, title, yaw, pitch })),
    [space.hotspots]
  );

  return (
    <PanoramaViewer
      ref={viewer}
      className="h-[100dvh] w-full"
      src={mediaUrl(space.panorama!.id, session)}
      width={space.panorama!.width}
      height={space.panorama!.height}
      initialView={{ yaw: space.initialYaw, pitch: space.initialPitch }}
      pins={pins}
      activeId={active?.id}
      onPinClick={setPanel}
      toolbar={
        <button type="button" className={toolButtonClass} onClick={() => setPanel('list')} aria-label={`All memories (${space.hotspots.length})`}>
          <List className="h-5 w-5" /> {space.hotspots.length}
        </button>
      }
    >
      {(container) => (
        <>
          {!entered && (
            <div className="animate-in fade-in-0 absolute inset-0 z-20 flex items-center justify-center bg-black/55 p-6 backdrop-blur-sm duration-700">
              <div className="stitch-landing max-h-full w-full max-w-md overflow-y-auto rounded-2xl p-8 text-center shadow-2xl">
                <MemoryLaneLogo className="mb-6 justify-center" />
                <h1 className="font-headline-lg break-words">{space.title}</h1>
                {space.description && (
                  <p className="font-body-md mt-3 whitespace-pre-wrap break-words text-[var(--color-on-surface-variant)]">{space.description}</p>
                )}
                <button
                  type="button"
                  autoFocus
                  onClick={() => setEntered(true)}
                  className="mt-6 rounded-lg bg-[var(--color-primary)] px-8 py-3 font-label-lg text-[var(--color-on-primary)] hover:bg-[var(--color-primary-container)]"
                >
                  Step inside
                </button>
                <p className="font-body-sm mt-4 text-[var(--color-on-surface-variant)]">
                  Drag to look around. Tap the glowing circles to open a memory.
                </p>
              </div>
            </div>
          )}
          <SidePanel
            open={panel === 'list' || !!active}
            onClose={() => setPanel(null)}
            title={active?.title ?? 'Memories'}
            eyebrow={active ? TYPE_LABELS[active.type] : undefined}
            container={container}
          >
            {active ? (
              <MemoryContent hotspot={active} session={session} />
            ) : (
              <MemoryList
                hotspots={space.hotspots}
                onSelect={(hotspot) => {
                  viewer.current?.lookAt(hotspot);
                  setPanel(hotspot.id);
                }}
              />
            )}
          </SidePanel>
        </>
      )}
    </PanoramaViewer>
  );
}
