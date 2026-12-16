import { createAdminClient } from "@/lib/supabase/admin";
import { cronAuthorized } from "@/lib/cron-auth";
import { runEnrichment } from "@/lib/enrich/enrich";

export const runtime = "nodejs";
export const maxDuration = 60;

// Scheduled (e.g. every 15 minutes): checks the next websites and looks for published emails.
async function handle(request: Request) {
  if (!cronAuthorized(request)) return new Response("Unauthorized", { status: 401 });
  const supabase = createAdminClient();
  const { data: job } = await supabase.from("job_runs").insert({ job_name: "enrich" }).select("id").single();
  try {
    const counts = await runEnrichment(supabase, { limit: 12, budgetMs: 45_000 });
    await supabase.from("job_runs").update({ finished_at: new Date().toISOString(), status: "ok", counts }).eq("id", job?.id);
    return Response.json({ ok: true, ...counts });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await supabase.from("job_runs").update({ finished_at: new Date().toISOString(), status: "error", error: msg }).eq("id", job?.id);
    return Response.json({ ok: false, error: msg }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
