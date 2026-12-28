import { LandingPage } from "@/components/landing/LandingPage";
import type { Metadata } from "next";
import { PDF_PRICE_PAISE, SITE_URL } from "@/utils/site";

export const metadata: Metadata = {
  title: { absolute: "MemoryLane: Everyone’s Memories in One Book" },
  description: "Create beautiful collaborative memory books with friends and family. Collect photos, messages, and special moments for birthdays, weddings, anniversaries, and more.",
  alternates: {
    canonical: "/",
  },
};

export default function Home() {
  // JSON-LD structured data for better SEO
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    "name": "MemoryLane",
    "applicationCategory": "LifestyleApplication",
    "description": "Collect memories, photos, and messages from friends and family to create a meaningful keepsake for life's special moments.",
    "operatingSystem": "Any",
    "offers": {
      "@type": "Offer",
      "description": "One finished book as a PDF",
      "price": String(PDF_PRICE_PAISE / 100),
      "priceCurrency": "INR"
    },
    "featureList": [
      "Collaborative memory collection",
      "Photo and message sharing",
      "Beautiful memory books",
      "Special occasion keepsakes",
      "Easy sharing with friends and family"
    ]
  };

  const organizationJsonLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    "name": "MemoryLane",
    "url": SITE_URL,
    "logo": `${SITE_URL}/web-app-manifest-512x512.png`
  };

  return (
    <>
      {/* Add JSON-LD structured data */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationJsonLd) }}
      />
      <main>
        <LandingPage />
      </main>
    </>
  );
}
