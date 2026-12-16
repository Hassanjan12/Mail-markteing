import type { SupabaseClient } from "@supabase/supabase-js";
import { analyzeHtml, extractEmailCandidates, findContactLinks, pickBestEmail } from "./extract";
import { PoliteFetcher } from "./http";
import { scoreWebsite, type Issue } from "./score";
import { isSharedHost, normalizeHost, priorityScore } from "@/lib/leads-utils";

export const MAX_ATTEMPTS = 3;

export type LeadToEnrich = {
  id: string;
  business_name: string;
  website_url: string | null;
  rating: number | null;
  review_count: number | null;
  enrich_attempts: number | null;
};

export type EnrichOutcome =
  | { kind: "done"; update: Record<string, unknown>; note: string }
  | { kind: "retry"; note: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Checks one lead's website and looks for the email the business published itself. Never guesses emails. */
export async function enrichLead(lead: LeadToEnrich, fetcher: PoliteFetcher, signal?: AbortSignal): Promise<EnrichOutcome> {
  const nowIso = new Date().toISOString();
  const attempts = (lead.enrich_attempts ?? 0) + 1;
  const base = { enriched_at: nowIso, enrich_attempts: attempts };
  const prio = (hasWebsite: boolean, websiteScore: number | null) =>
    priorityScore({ hasWebsite, websiteScore, rating: lead.rating, reviewCount: lead.review_count });
  const done = (fields: Record<string, unknown>, note: string): EnrichOutcome => ({ kind: "done", update: { ...base, ...fields }, note });

  const host = normalizeHost(lead.website_url);
  if (!lead.website_url || !host) {
    const issues: Issue[] = [{ code: "no_website", text: "The business has no website on its Google listing." }];
    // Top prospect, but no published email to use: reach them another way (phone, Instagram, in person).
    return done({ website_score: 0, website_issues: issues, status: "no_email", priority_score: prio(false, 0) }, "no website");
  }
  if (isSharedHost(host)) {
    const issues: Issue[] = [{ code: "social_only", text: "The business only has a social media or third-party page, not its own website." }];
    // We do not scrape social networks (their terms forbid it).
    return done({ website_score: 15, website_issues: issues, status: "no_email", priority_score: prio(false, 15) }, `social page only (${host})`);
  }

  const url = /^https?:\/\//i.test(lead.website_url) ? lead.website_url : `http://${lead.website_url}`;
  const home = await fetcher.get(url, signal);
  if (home.blocked) {
    return done({ status: "no_email" }, "robots.txt does not allow checking this site: skipped");
  }
  if (home.status === 0) {
    if (attempts < MAX_ATTEMPTS) return { kind: "retry", note: `site did not load (${home.error ?? "error"}), will retry` };
    const issues: Issue[] = [{ code: "unreachable", text: "The website did not load when we tried, several times." }];
    return done({ website_score: 5, website_issues: issues, status: "no_email", priority_score: prio(true, 5) }, `unreachable: ${home.error ?? ""}`);
  }
  if (!home.ok) {
    const issues: Issue[] = [{ code: "http_error", text: `The homepage shows an error (HTTP ${home.status}).` }];
    return done({ website_score: 10, website_issues: issues, status: "no_email", priority_score: prio(true, 10) }, `homepage HTTP ${home.status}`);
  }

  const https = new URL(home.finalUrl).protocol === "https:";
  const { score, issues } = scoreWebsite(analyzeHtml(home.html), { https, loadMs: home.ms });

  const candidates = extractEmailCandidates(home.html, home.finalUrl, false);
  for (const link of findContactLinks(home.html, home.finalUrl, 3)) {
    if (signal?.aborted) break;
    await sleep(300); // be gentle with small business servers
    const page = await fetcher.get(link, signal);
    if (page.ok && page.html) candidates.push(...extractEmailCandidates(page.html, page.finalUrl, true));
  }
  const { picked, rejected } = pickBestEmail(candidates, { host: normalizeHost(home.finalUrl) ?? host, businessName: lead.business_name });

  return done(
    {
      website_score: score,
      website_issues: issues,
      status: picked ? "enriched" : "no_email",
      priority_score: prio(true, score),
      ...(picked ? { email: picked.email, email_source_url: picked.sourceUrl, email_found_at: nowIso } : {}),
    },
    `site score ${score}; ${picked ? "email found" : "no published email"}; ${rejected} other address(es) skipped`,
  );
}

export type EnrichCounts = { processed: number; withEmail: number; noEmail: number; retry: number; failed: number; notStarted: number };

/**
 * Processes the next leads with status "found" (highest priority first).
 * Idempotent: a lead is only updated while it is still "found", so re-runs never clash.
 */
export async function runEnrichment(
  supabase: SupabaseClient,
  opts: { limit?: number; budgetMs?: number; concurrency?: number; marketIds?: string[]; fetchImpl?: typeof fetch } = {},
): Promise<EnrichCounts> {
  const start = Date.now();
  const deadline = start + (opts.budgetMs ?? 45_000);
  let q = supabase
    .from("leads")
    .select("id, business_name, website_url, rating, review_count, enrich_attempts")
    .eq("status", "found")
    .lt("enrich_attempts", MAX_ATTEMPTS)
    .order("priority_score", { ascending: false })
    .limit(opts.limit ?? 8);
  if (opts.marketIds?.length) q = q.in("market_id", opts.marketIds);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const leads = (data ?? []) as LeadToEnrich[];

  const fetcher = new PoliteFetcher(opts.fetchImpl);
  const counts: EnrichCounts = { processed: 0, withEmail: 0, noEmail: 0, retry: 0, failed: 0, notStarted: 0 };
  let next = 0;

  const worker = async () => {
    while (next < leads.length) {
      const lead = leads[next++];
      const left = deadline - Date.now();
      if (left < 10_000) { counts.notStarted++; continue; } // not enough time: leave it for the next run
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), Math.min(25_000, left));
      try {
        const out = await enrichLead(lead, fetcher, ctrl.signal);
        if (out.kind === "done") {
          const { error: upErr } = await supabase.from("leads").update(out.update).eq("id", lead.id).eq("status", "found");
          if (upErr) throw new Error(upErr.message);
          if (out.update.status === "enriched") counts.withEmail++;
          else counts.noEmail++;
        } else {
          await supabase.from("leads").update({ enrich_attempts: (lead.enrich_attempts ?? 0) + 1 }).eq("id", lead.id);
          counts.retry++;
        }
        await supabase.from("activity_log").insert({ lead_id: lead.id, action: "enrich", details: { note: out.note } });
        counts.processed++;
      } catch (e) {
        // One failing website must never stop the batch.
        counts.failed++;
        await supabase.from("leads").update({ enrich_attempts: (lead.enrich_attempts ?? 0) + 1 }).eq("id", lead.id);
        await supabase.from("activity_log").insert({ lead_id: lead.id, action: "enrich_error", details: { error: e instanceof Error ? e.message : String(e) } });
      } finally {
        clearTimeout(timer);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(opts.concurrency ?? 3, leads.length) }, worker));
  return counts;
}
