// Google Places API (New) - Text Search.
// TERMS: Google's Places terms limit how long and what Places data you may store/cache.
// As far as I know, place_id may be stored indefinitely, other fields only for a limited time.
// I'm not certain of the current rules: check them before relying on stored Places data,
// and keep only what you need. Leads that never respond are auto-deleted in Phase 10.
// COST: the fields requested decide the price tier (phone, website and rating are in a
// higher-priced tier than basic fields). Check current pricing and set a budget alert.

export type PlaceResult = {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  website: string | null;
  rating: number | null;
  reviewCount: number | null;
  closed: boolean;
};

const FIELD_MASK = [
  "nextPageToken",
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.nationalPhoneNumber",
  "places.websiteUri",
  "places.rating",
  "places.userRatingCount",
  "places.businessStatus",
].join(",");

export async function searchText(opts: {
  query: string;
  regionCode: string;
  languageCode: string;
  pageToken?: string;
  pageSize?: number;
}): Promise<{ places: PlaceResult[]; nextPageToken: string | null }> {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) throw new Error("GOOGLE_PLACES_API_KEY is not set");

  const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": FIELD_MASK,
    },
    body: JSON.stringify({
      textQuery: opts.query,
      regionCode: opts.regionCode,
      languageCode: opts.languageCode,
      pageSize: opts.pageSize ?? 20,
      ...(opts.pageToken ? { pageToken: opts.pageToken } : {}),
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Places API ${res.status}: ${text.slice(0, 300)}`);
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const json: any = await res.json();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const places: PlaceResult[] = (json.places ?? []).map((p: any) => ({
    id: String(p.id),
    name: p.displayName?.text ?? "",
    address: p.formattedAddress ?? null,
    phone: p.nationalPhoneNumber ?? null,
    website: p.websiteUri ?? null,
    rating: typeof p.rating === "number" ? p.rating : null,
    reviewCount: typeof p.userRatingCount === "number" ? p.userRatingCount : null,
    closed: p.businessStatus === "CLOSED_PERMANENTLY",
  }));
  return { places, nextPageToken: json.nextPageToken ?? null };
}
