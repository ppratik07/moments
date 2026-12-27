import Image from 'next/image';
import type { BoothPhoto } from '@/lib/booth/api';

export function BoothGallery<T extends BoothPhoto>({
  photos,
  action,
}: {
  photos: T[];
  action?: (photo: T) => React.ReactNode;
}) {
  return (
    <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
      {photos.map((photo) => (
        <li key={photo.imageUrl} className="min-w-0">
          <Image
            src={photo.imageUrl}
            alt={photo.caption || `Photo by ${photo.name}`}
            width={400}
            height={400}
            sizes="(min-width: 640px) 25vw, 50vw"
            className="aspect-square w-full rounded-lg object-cover shadow-sm"
          />
          <p className="mt-2 break-words font-semibold">{photo.name}</p>
          {photo.caption && <p className="break-words text-sm">{photo.caption}</p>}
          {action?.(photo)}
        </li>
      ))}
    </ul>
  );
}
