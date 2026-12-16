import type { SupabaseClient } from "@supabase/supabase-js";
import { runCampaign } from "@/lib/discover";
import { runEnrichment } from "@/lib/enrich/enrich";
import { runDrafting } from "@/lib/ai/draft";
import { runSending } from "@/lib/mail/send";
import { runReplyCheck } from "@/lib/mail/replies";
import { closeNoReply, dailySummary, retentionCleanup } from "@/lib/maintenance";

export type StepResult = { step: string; ok: boolean; counts?: unknown; error?: string };

async function step(supabase: SupabaseClient, name: string, fn: () => Promise<unknown>, results: StepResult[]) {
  const { data: job } = await supabase.from("job_runs").insert({ job_name: name }).select("id").single();
  try {
    const counts = await fn();
    await supabase.from("job_runs").update({ finished_at: new Date().toISOString(), status: "ok", counts: counts ?? {} }).eq("id", job?.id);
    results.push({ step: name, ok: true, counts });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await supabase.from("job_runs").update({ finished_at: new Date().toISOString(), status: "error", error: msg.slice(0, 1000) }).eq("id", job?.id);
    results.push({ step: name, ok: false, error: msg });
  }
}

/**
 * One pass of the whole machine, inside one ~55 s server call:
 * read replies (opt-outs first!) → check websites → write emails → send → housekeeping.
 * Every step is small and safe to repeat; the next pass continues where this one stopped.
 */
export async function runPass(
  supabase: SupabaseClient,
  opts: { marketIds?: string[]; budgetMs?: number; discover?: boolean; housekeeping?: boolean } = {},
): Promise<StepResult[]> {
  const deadline = Date.now() + (opts.budgetMs ?? 52_000);
  const left = () => deadline - Date.now();
  const results: StepResult[] = [];
  const ids = opts.marketIds;

  await step(supabase, "replies", () => runReplyCheck(supabase, { marketIds: ids }), results);

  if (opts.discover && left() > 35_000) {
    // At most one campaign per pass, and each campaign at most once every 20 hours.
    const since = new Date(Date.now() - 20 * 3600_000).toISOString();
    let q = supabase
      .from("campaigns")
      .select("id, name, markets!inner(active, autopilot)")
      .eq("status", "active")
      .eq("auto_run", true)
      .eq("markets.active", true)
      .eq("markets.autopilot", true)
      .or(`last_run_at.is.null,last_run_at.lt.${since}`)
      .order("last_run_at", { ascending: true, nullsFirst: true })
      .limit(1);
    if (ids?.length) q = q.in("market_id", ids);
    const { data } = await q;
    if (data?.[0]) await step(supabase, "discover", () => runCampaign(supabase, data[0].id, { budgetMs: 12_000 }), results);
  }

  if (left() > 30_000) await step(supabase, "enrich", () => runEnrichment(supabase, { limit: 4, budgetMs: Math.min(14_000, left() - 25_000), marketIds: ids }), results);
  if (left() > 30_000) await step(supabase, "draft", () => runDrafting(supabase, { limit: 2, budgetMs: left() - 8_000, marketIds: ids }), results);
  if (left() > 5_000) await step(supabase, "send", () => runSending(supabase, { marketIds: ids }), results);

  if (opts.housekeeping && left() > 3_000) {
    await step(supabase, "housekeeping", async () => ({
      closed: await closeNoReply(supabase),
      deleted_old_leads: await retentionCleanup(supabase),
      summary: await dailySummary(supabase),
    }), results);
  }
  return results;
}

/** Plain-language one-liner per step, for the dashboard. */
export function describe(results: StepResult[]): string[] {
  return results.map((r) => {
    if (!r.ok) return `${r.step}: ⚠ ${r.error}`;
    const c = (r.counts ?? {}) as Record<string, unknown>;
    const notes = Array.isArray(c.notes) && c.notes.length ? ` (${(c.notes as string[]).join("; ")})` : "";
    const errs = Array.isArray(c.errors) && c.errors.length ? ` ⚠ ${(c.errors as string[]).join("; ")}` : "";
    switch (r.step) {
      case "replies": return `Replies: ${c.matched ?? 0} new, ${c.stops ?? 0} STOP, ${c.bounces ?? 0} bounce(s)${notes}`;
      case "discover": return `New businesses found: ${c.inserted ?? 0}`;
      case "enrich": return `Websites checked: ${c.processed ?? 0}, emails found: ${c.withEmail ?? 0}`;
      case "draft": return `Emails written: ${c.drafted ?? 0}${errs}`;
      case "send": return `Sent: ${c.sent ?? 0}${c.dryRun ? `, dry-run (not really sent): ${c.dryRun}` : ""}${c.blocked ? `, blocked by safety rules: ${c.blocked}` : ""}${notes}`;
      case "housekeeping": return `Housekeeping: closed ${c.closed ?? 0}, deleted old ${c.deleted_old_leads ?? 0}, summary: ${c.summary ?? "–"}`;
      default: return r.step;
    }
  });
}
