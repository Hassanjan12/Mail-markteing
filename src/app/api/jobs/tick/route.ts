import { createAdminClient } from "@/lib/supabase/admin";
import { cronAuthorized } from "@/lib/cron-auth";
import { runPass } from "@/lib/pipeline";

export const runtime = "nodejs";
export const maxDuration = 60;

// Autopilot heartbeat. Call every 10–15 minutes from pg_cron with: Authorization: Bearer <CRON_SECRET>
// Works only on markets where you switched Autopilot ON (Settings). Dry run still applies.
async function handle(request: Request) {
  if (!cronAuthorized(request)) return new Response("Unauthorized", { status: 401 });
  const supabase = createAdminClient();
  const { data: markets, error } = await supabase.from("markets").select("id").eq("active", true).eq("autopilot", true);
  if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });
  const ids = (markets ?? []).map((m) => m.id as string);
  if (!ids.length) return Response.json({ ok: true, note: "Autopilot is OFF for all markets" });
  const results = await runPass(supabase, { marketIds: ids, discover: true, housekeeping: true, budgetMs: 54_000 });
  return Response.json({ ok: results.every((r) => r.ok), results });
}

export const GET = handle;
export const POST = handle;
