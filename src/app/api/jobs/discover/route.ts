import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { runCampaign } from "@/lib/discover";

export const runtime = "nodejs";
export const maxDuration = 60;

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Called on a schedule (pg_cron) with: Authorization: Bearer <CRON_SECRET>
async function handle(request: Request) {
  if (!authorized(request)) return new Response("Unauthorized", { status: 401 });

  const supabase = createAdminClient();
  const { data: job } = await supabase.from("job_runs").insert({ job_name: "discover" }).select("id").single();
  const totals = { campaigns: 0, fetched: 0, inserted: 0, duplicates: 0, skipped: 0, failed: 0 };
  const errors: string[] = [];

  const { data: campaigns, error } = await supabase
    .from("campaigns")
    .select("id, name, markets!inner(active)")
    .eq("status", "active")
    .eq("auto_run", true)
    .eq("markets.active", true);
  if (error) {
    await supabase.from("job_runs").update({ finished_at: new Date().toISOString(), status: "error", error: error.message }).eq("id", job?.id);
    return Response.json({ ok: false, error: error.message }, { status: 500 });
  }

  // One failing campaign must never stop the others.
  for (const c of campaigns ?? []) {
    try {
      const counts = await runCampaign(supabase, c.id);
      totals.campaigns++;
      totals.fetched += counts.fetched;
      totals.inserted += counts.inserted;
      totals.duplicates += counts.duplicates;
      totals.skipped += counts.skipped;
    } catch (e) {
      totals.failed++;
      errors.push(`${c.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  await supabase
    .from("job_runs")
    .update({
      finished_at: new Date().toISOString(),
      status: errors.length && !totals.campaigns ? "error" : "ok",
      counts: totals,
      error: errors.length ? errors.join(" | ").slice(0, 1000) : null,
    })
    .eq("id", job?.id);

  return Response.json({ ok: true, ...totals, errors });
}

export const GET = handle;
export const POST = handle;
