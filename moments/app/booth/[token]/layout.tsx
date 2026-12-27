import type { Metadata } from 'next';

// Event links are for guests only: keep them out of search results and referrers.
export const metadata: Metadata = {
  title: 'Photo booth',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
  alternates: { canonical: null },
};

export default function BoothLayout({ children }: { children: React.ReactNode }) {
  return children;
}
