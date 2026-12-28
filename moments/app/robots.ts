import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/utils/site';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      // Personal pages, and private links that should only reach the people they are sent to.
      disallow: [
        '/dashboard', '/orders', '/new-project', '/contribution/', '/download/', '/previewbook/', '/project/',
        '/thank-you/', '/spaces', '/s/', '/booth/', '/api/', '/success', '/fail',
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
