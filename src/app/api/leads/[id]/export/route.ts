import { createClient } from "@/lib/supabase/server";

// Export everything stored about one business (privacy request). Login required (proxy + RLS).
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: lead } = await supabase.from("leads").select("*").eq("id", id).maybeSingle();
  if (!lead) return new Response("Not found", { status: 404 });
  const [{ data: emails }, { data: log }, { data: demos }] = await Promise.all([
    supabase.from("emails").select("*").eq("lead_id", id),
    supabase.from("activity_log").select("*").eq("lead_id", id),
    supabase.from("demo_requests").select("*").eq("lead_id", id),
  ]);
  return new Response(JSON.stringify({ exported_at: new Date().toISOString(), lead, emails, demo_requests: demos, activity: log }, null, 2), {
    headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="lead-${id}.json"` },
  });
}
