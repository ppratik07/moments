/** The site's own address, without a trailing slash. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '');

/** Shown on the help and legal pages. Set it to an inbox someone reads. */
export const SUPPORT_EMAIL = process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim() || '';

/** What one finished book costs. Keep in step with BOOK_PRICE_PAISE on the server. */
export const PDF_PRICE_PAISE = 9900;
export const PDF_PRICE = `₹${PDF_PRICE_PAISE / 100}`;
