import type { Metadata } from 'next';

// Private share links: keep them out of search results and referrer headers.
export const metadata: Metadata = {
  title: 'A memory space for you',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
  alternates: { canonical: null },
};

export default function SharedSpaceLayout({ children }: { children: React.ReactNode }) {
  return children;
}
