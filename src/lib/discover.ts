import type { SupabaseClient } from "@supabase/supabase-js";
import { searchText } from "@/lib/places";
import { isSharedHost, normalizeHost, phoneDigits, priorityScore } from "@/lib/leads-utils";

const MAX_PAGES = 5;          // hard cap per run: at most 100 results fetched (cost guard)
const HARD_CAP_NEW = 100;     // never insert more than this per run

export type DiscoverCounts = { fetched: number; inserted: number; duplicates: number; skipped: number; pages: number };

/** Host used only for duplicate detection (null for Facebook etc., which many businesses share). */
function dedupeHost(url?: string | null) {
  const h = normalizeHost(url);
  return h && !isSharedHost(h) ? h : null;
}

const MARKET_REGION: Record<string, { regionCode: string; languageCode: string; leadLanguage: string }> = {
  RO: { regionCode: "RO", languageCode: "ro", leadLanguage: "ro" },
  LB: { regionCode: "LB", languageCode: "en", leadLanguage: "ar-lb" },
};

/**
 * Finds new businesses for one campaign and saves them as leads (status "found").
 * Safe to re-run: duplicates (place id, website, phone) are skipped, never inserted twice.
 */
export async function runCampaign(
  supabase: SupabaseClient,
  campaignId: string,
  opts: { budgetMs?: number } = {},
): Promise<DiscoverCounts> {
  const startedAt = Date.now();
  const budgetMs = opts.budgetMs ?? 40_000; // stop fetching more pages before the server time limit
  const { data: campaign, error } = await supabase
    .from("campaigns")
    .select("id, market_id, city, category, language, max_new_per_run, markets(code)")
    .eq("id", campaignId)
    .single();
  if (error || !campaign) throw new Error(`Campaign not found: ${error?.message ?? campaignId}`);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const marketCode: string = (campaign as any).markets?.code;
  const region = MARKET_REGION[marketCode];
  if (!region) throw new Error(`Unknown market ${marketCode}`);

  const target = Math.min(campaign.max_new_per_run ?? 50, HARD_CAP_NEW);
  const counts: DiscoverCounts = { fetched: 0, inserted: 0, duplicates: 0, skipped: 0, pages: 0 };
  const query = `${campaign.category} ${campaign.city}`;
  let pageToken: string | undefined;

  while (counts.inserted < target && counts.pages < MAX_PAGES && Date.now() - startedAt < budgetMs) {
    const page = await searchText({
      query,
      regionCode: region.regionCode,
      languageCode: region.languageCode,
      pageToken,
    });
    counts.pages++;
    counts.fetched += page.places.length;

    const candidates = page.places.filter((p) => {
      if (p.closed || !p.name) { counts.skipped++; return false; }
      return true;
    });

    // One batched lookup for existing leads (across ALL campaigns and markets).
    const ids = candidates.map((p) => p.id);
    const hosts = candidates.map((p) => dedupeHost(p.website)).filter((x): x is string => !!x);
    const phones = candidates.map((p) => phoneDigits(p.phone)).filter((x): x is string => !!x);
    const known = { ids: new Set<string>(), hosts: new Set<string>(), phones: new Set<string>() };
    const lookups: Promise<void>[] = [];
    if (ids.length) lookups.push(Promise.resolve(supabase.from("leads").select("place_id").in("place_id", ids)).then(({ data }) => { data?.forEach((r) => known.ids.add(r.place_id)); }));
    if (hosts.length) lookups.push(Promise.resolve(supabase.from("leads").select("website_host").in("website_host", hosts)).then(({ data }) => { data?.forEach((r) => known.hosts.add(r.website_host)); }));
    if (phones.length) lookups.push(Promise.resolve(supabase.from("leads").select("phone_digits").in("phone_digits", phones)).then(({ data }) => { data?.forEach((r) => known.phones.add(r.phone_digits)); }));
    await Promise.all(lookups);

    // Decide which candidates are new, then save them in ONE batch (much faster than one by one).
    const rows: Record<string, unknown>[] = [];
    for (const p of candidates) {
      if (counts.inserted + rows.length >= target) break;
      const host = dedupeHost(p.website);
      const digits = phoneDigits(p.phone);
      if (known.ids.has(p.id) || (host && known.hosts.has(host)) || (digits && known.phones.has(digits))) {
        counts.duplicates++;
        continue;
      }
      known.ids.add(p.id);
      if (host) known.hosts.add(host);
      if (digits) known.phones.add(digits);
      rows.push({
        market_id: campaign.market_id,
        campaign_id: campaign.id,
        place_id: p.id,
        business_name: p.name,
        category: campaign.category,
        address: p.address,
        city: campaign.city,
        phone: p.phone,
        website_url: p.website,
        website_host: host,
        phone_digits: digits,
        rating: p.rating,
        review_count: p.reviewCount,
        language: campaign.language ?? region.leadLanguage,
        priority_score: priorityScore({ hasWebsite: !!p.website, rating: p.rating, reviewCount: p.reviewCount }),
        status: "found",
      });
    }
    if (rows.length) {
      const { error: batchErr } = await supabase.from("leads").insert(rows);
      if (!batchErr) {
        counts.inserted += rows.length;
      } else if (batchErr.code === "23505") {
        // A duplicate slipped in (another run at the same time): fall back to one by one.
        for (const row of rows) {
          const { error: oneErr } = await supabase.from("leads").insert(row);
          if (!oneErr) counts.inserted++;
          else if (oneErr.code === "23505") counts.duplicates++;
          else throw new Error(`Insert failed: ${oneErr.message}`);
        }
      } else {
        throw new Error(`Insert failed: ${batchErr.message}`);
      }
    }

    if (!page.nextPageToken) break;
    pageToken = page.nextPageToken;
  }

  await supabase.from("campaigns").update({ last_run_at: new Date().toISOString(), last_run_counts: counts }).eq("id", campaign.id);
  return counts;
}
