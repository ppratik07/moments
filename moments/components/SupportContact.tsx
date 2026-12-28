import { SUPPORT_EMAIL } from '@/utils/site';

/** The support address as a link, or a plain name until one is set. */
export function SupportContact() {
  if (!SUPPORT_EMAIL) return <>the MemoryLane team</>;
  return (
    <a href={`mailto:${SUPPORT_EMAIL}`} className="text-gray-900 hover:underline">
      {SUPPORT_EMAIL}
    </a>
  );
}
