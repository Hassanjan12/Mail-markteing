// Pure helpers for lead finding (no framework imports, easy to test).

export const CATEGORY_PRESETS = [
  "restaurant", "cafe", "hair salon", "beauty salon", "dentist", "clinic",
  "gym", "real estate agency", "hotel", "car repair", "bakery", "lawyer", "pharmacy",
] as const;

/** "https://www.Example.com/path" -> "example.com". Returns null if not a usable URL. */
export function normalizeHost(url?: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    return host.includes(".") ? host : null;
  } catch {
    return null;
  }
}

/** "+40 21 123 4567" -> "40211234567". Returns null if fewer than 6 digits. */
export function phoneDigits(phone?: string | null): string | null {
  const d = (phone ?? "").replace(/\D/g, "");
  return d.length >= 6 ? d : null;
}

/**
 * Priority 0-100. Highest for businesses with NO website or a bad one AND good reviews:
 * they have customers but no site, so they are the easiest sale.
 * Phase 3 recomputes this with the real website score once the site has been checked.
 */
export function priorityScore(input: {
  hasWebsite: boolean;
  websiteScore?: number | null; // 0-100, higher = better site
  rating?: number | null;
  reviewCount?: number | null;
}): number {
  let websitePart: number;
  if (!input.hasWebsite) websitePart = 55;
  else if (input.websiteScore == null) websitePart = 20; // not checked yet
  else websitePart = Math.round(((100 - input.websiteScore) / 100) * 55);

  const rating = input.rating ?? 0;
  const ratingPart = rating >= 4.5 ? 25 : rating >= 4.2 ? 20 : rating >= 4.0 ? 14 : rating >= 3.5 ? 6 : 0;

  const reviews = input.reviewCount ?? 0;
  const reviewPart = reviews <= 0 ? 0 : Math.min(20, Math.round(Math.log10(reviews + 1) * 8));

  return Math.max(0, Math.min(100, websitePart + ratingPart + reviewPart));
}

/** Social / link-in-bio / free-builder hosts: many unrelated businesses share these, so they are
 *  NOT a real "own website" and must not be used to detect duplicates. */
const SHARED_HOSTS = [
  "facebook.com", "fb.com", "instagram.com", "linktr.ee", "tiktok.com", "twitter.com", "x.com",
  "linkedin.com", "youtube.com", "wa.me", "whatsapp.com", "business.site", "google.com", "goo.gl",
  "booking.com", "tripadvisor.com", "yelp.com", "wixsite.com", "blogspot.com", "wordpress.com",
];
export function isSharedHost(host?: string | null): boolean {
  if (!host) return false;
  return SHARED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}
