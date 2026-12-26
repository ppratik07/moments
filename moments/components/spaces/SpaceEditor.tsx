'use client';

import { useMemo, useRef, useState } from 'react';
import { Compass, Eye, List, Pencil, Plus, Move, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api, mediaUrl, type Hotspot, type OwnedSpace } from '@/lib/spaces/api';
import { PanoramaViewer, toolButtonClass, type View, type ViewerHandle } from './PanoramaViewer';
import { SidePanel } from './SidePanel';
import { MemoryContent, TYPE_LABELS } from './MemoryContent';
import { MemoryList } from './MemoryList';
import { HotspotForm } from './HotspotForm';

type Panel =
  | { kind: 'view' | 'edit'; id: string }
  | { kind: 'create'; position: View }
  | { kind: 'list' }
  | null;

type Props = {
  space: OwnedSpace;
  session: string;
  getToken: () => Promise<string | null>;
  onChange: (update: (space: OwnedSpace) => OwnedSpace) => void;
};

export function SpaceEditor({ space, session, getToken, onChange }: Props) {
  const viewer = useRef<ViewerHandle>(null);
  const [editing, setEditing] = useState(true);
  const [panel, setPanel] = useState<Panel>(null);
  const [movingId, setMovingId] = useState<string | null>(null);
  const active = panel && 'id' in panel ? space.hotspots.find((h) => h.id === panel.id) : undefined;

  const pins = useMemo(
    () => space.hotspots.map(({ id, type, title, yaw, pitch }) => ({ id, type, title, yaw, pitch })),
    [space.hotspots]
  );

  const upsert = (hotspot: Hotspot) =>
    onChange((current) => ({
      ...current,
      hotspots: current.hotspots.some((h) => h.id === hotspot.id)
        ? current.hotspots.map((h) => (h.id === hotspot.id ? hotspot : h))
        : [...current.hotspots, hotspot],
    }));

  const fail = (err: unknown) => toast.error(err instanceof Error ? err.message : 'Something went wrong');

  const pick = async (position: View) => {
    if (!movingId) return setPanel({ kind: 'create', position });
    const id = movingId;
    setMovingId(null);
    try {
      const result = await api<{ hotspot: Hotspot }>(`/api/spaces/${space.id}/hotspots/${id}`, {
        method: 'PATCH',
        token: await getToken(),
        body: position,
      });
      upsert(result.hotspot);
      toast.success('Memory moved');
    } catch (err) {
      fail(err);
    }
  };

  const remove = async (hotspot: Hotspot) => {
    if (!confirm(`Delete "${hotspot.title}"? This cannot be undone.`)) return;
    try {
      await api(`/api/spaces/${space.id}/hotspots/${hotspot.id}`, { method: 'DELETE', token: await getToken() });
      onChange((current) => ({ ...current, hotspots: current.hotspots.filter((h) => h.id !== hotspot.id) }));
      setPanel(null);
    } catch (err) {
      fail(err);
    }
  };

  const saveOpeningView = async () => {
    const view = viewer.current!.getView();
    try {
      await api(`/api/spaces/${space.id}`, {
        method: 'PATCH',
        token: await getToken(),
        body: { initialYaw: view.yaw, initialPitch: view.pitch },
      });
      onChange((current) => ({ ...current, initialYaw: view.yaw, initialPitch: view.pitch }));
      toast.success('Visitors will now start from this view');
    } catch (err) {
      fail(err);
    }
  };

  const panelTitle =
    panel?.kind === 'create' ? 'New memory' : panel?.kind === 'list' ? 'Memories' : panel?.kind === 'edit' ? 'Edit memory' : active?.title;

  return (
    <PanoramaViewer
      ref={viewer}
      className="h-full w-full"
      src={mediaUrl(space.panorama!.id, session)}
      width={space.panorama!.width}
      height={space.panorama!.height}
      initialView={{ yaw: space.initialYaw, pitch: space.initialPitch }}
      pins={pins}
      activeId={movingId ?? active?.id}
      onPinClick={(id) => !movingId && setPanel({ kind: 'view', id })}
      onPick={editing ? pick : undefined}
      toolbar={
        <>
          <button type="button" className={toolButtonClass} onClick={() => setPanel({ kind: 'list' })} aria-label={`All memories (${space.hotspots.length})`}>
            <List className="h-5 w-5" /> {space.hotspots.length}
          </button>
          {editing && (
            <>
              <button
                type="button"
                className={toolButtonClass}
                onClick={() => void pick(viewer.current!.getView())}
                aria-label={movingId ? 'Move here' : 'Add a memory in the middle of the view'}
              >
                <Plus className="h-5 w-5" />
              </button>
              <button type="button" className={toolButtonClass} onClick={saveOpeningView} aria-label="Use this as the opening view" title="Use this as the opening view">
                <Compass className="h-5 w-5" />
              </button>
            </>
          )}
        </>
      }
    >
      {(container) => (
        <>
          <div className="absolute left-4 top-4 z-10 flex rounded-full bg-black/55 p-1 backdrop-blur-md">
            {[
              { value: true, label: 'Edit', icon: Pencil },
              { value: false, label: 'Preview', icon: Eye },
            ].map(({ value, label, icon: Icon }) => (
              <button
                key={label}
                type="button"
                aria-pressed={editing === value}
                onClick={() => {
                  setEditing(value);
                  setMovingId(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium ${editing === value ? 'bg-white text-[#111c2d]' : 'text-white'}`}
              >
                <Icon className="h-4 w-4" aria-hidden /> {label}
              </button>
            ))}
          </div>

          {editing && (
            <div className="pointer-events-none absolute inset-x-4 top-20 z-10 flex justify-center sm:top-4 sm:pl-40" role="status">
              <p className="pointer-events-auto rounded-full bg-black/55 px-4 py-2 text-center text-sm text-white backdrop-blur-md">
                {movingId ? (
                  <>
                    Click the new spot for this memory.{' '}
                    <button type="button" className="ml-2 underline" onClick={() => setMovingId(null)}>
                      Cancel
                    </button>
                  </>
                ) : (
                  'Click anywhere to leave a memory'
                )}
              </p>
            </div>
          )}

          <SidePanel
            open={!!panel && (panel.kind === 'create' || panel.kind === 'list' || !!active)}
            onClose={() => setPanel(null)}
            title={panelTitle ?? ''}
            eyebrow={panel?.kind === 'view' && active ? TYPE_LABELS[active.type] : undefined}
            container={container}
            persistent={panel?.kind === 'create' || panel?.kind === 'edit'}
          >
            {panel?.kind === 'create' && (
              <HotspotForm
                spaceId={space.id}
                position={panel.position}
                getToken={getToken}
                onSaved={(hotspot) => {
                  upsert(hotspot);
                  setPanel(null);
                  toast.success('Memory saved');
                }}
              />
            )}
            {panel?.kind === 'edit' && active && (
              <HotspotForm
                key={active.id}
                spaceId={space.id}
                hotspot={active}
                getToken={getToken}
                onSaved={(hotspot) => {
                  upsert(hotspot);
                  setPanel({ kind: 'view', id: hotspot.id });
                }}
              />
            )}
            {panel?.kind === 'list' && (
              <MemoryList
                hotspots={space.hotspots}
                onSelect={(hotspot) => {
                  viewer.current?.lookAt(hotspot);
                  setPanel({ kind: 'view', id: hotspot.id });
                }}
              />
            )}
            {panel?.kind === 'view' && active && (
              <div className="flex flex-col gap-5">
                <MemoryContent hotspot={active} session={session} />
                {editing && (
                  <div className="flex gap-2 border-t border-[var(--color-outline-variant)]/50 pt-4">
                    {[
                      { label: 'Edit', icon: Pencil, onClick: () => setPanel({ kind: 'edit', id: active.id }) },
                      {
                        label: 'Move',
                        icon: Move,
                        onClick: () => {
                          setMovingId(active.id);
                          setPanel(null);
                        },
                      },
                      { label: 'Delete', icon: Trash2, onClick: () => void remove(active) },
                    ].map(({ label, icon: Icon, onClick }) => (
                      <button
                        key={label}
                        type="button"
                        onClick={onClick}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--color-outline-variant)] py-2.5 font-label-lg hover:bg-[var(--color-surface-container-low)]"
                      >
                        <Icon className="h-4 w-4" aria-hidden /> {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </SidePanel>
        </>
      )}
    </PanoramaViewer>
  );
}
