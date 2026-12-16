import type { SupabaseClient } from "@supabase/supabase-js";
import { loadMarkets, loadSettings } from "@/lib/config";
import { notifyOwner, sentLast24h } from "@/lib/mail/send";

const days = (n: number, now: Date) => new Date(now.getTime() - n * 24 * 3600_000).toISOString();

/** Leads that got the reminder and still did not answer are closed (never a third email). */
export async function closeNoReply(supabase: SupabaseClient, now = new Date()) {
  const s = await loadSettings(supabase);
  const { data } = await supabase
    .from("leads")
    .update({ status: "closed_no_reply" })
    .eq("status", "followup_sent")
    .lt("followup_sent_at", days(s.closed_after_followup_days, now))
    .select("id");
  return data?.length ?? 0;
}

/**
 * Privacy housekeeping: deletes leads that never answered once they are older than the retention period.
 * The opt-out list is kept (it is what guarantees we never contact them again).
 */
export async function retentionCleanup(supabase: SupabaseClient, now = new Date()) {
  const s = await loadSettings(supabase);
  const cutoff = new Date(now);
  cutoff.setMonth(cutoff.getMonth() - Math.max(1, s.retention_months));
  const { data, error } = await supabase
    .from("leads")
    .delete()
    .in("status", ["found", "enriched", "no_email", "draft_ready", "closed_no_reply", "bounced"])
    .lt("updated_at", cutoff.toISOString())
    .select("id");
  if (error) throw new Error(error.message);
  return data?.length ?? 0;
}

/** Once a day: a short summary email to you (needs Settings → Summary email and a mailbox). */
export async function dailySummary(supabase: SupabaseClient, now = new Date()) {
  const s = await loadSettings(supabase);
  if (!s.summary_email) return "no summary email set";
  if (s.last_summary_at && now.getTime() - new Date(s.last_summary_at).getTime() < 22 * 3600_000) return "already sent today";
  const since = days(1, now);
  const lines: string[] = [];
  for (const m of await loadMarkets(supabase)) {
    const [{ count: found }, { count: drafts }, { count: replies }, { count: interested }] = await Promise.all([
      supabase.from("leads").select("id", { count: "exact", head: true }).eq("market_id", m.id).gte("created_at", since),
      supabase.from("emails").select("id, leads!inner(market_id)", { count: "exact", head: true }).eq("leads.market_id", m.id).eq("approval_state", "draft"),
      supabase.from("emails").select("id, leads!inner(market_id)", { count: "exact", head: true }).eq("leads.market_id", m.id).eq("kind", "inbound").gte("received_at", since),
      supabase.from("leads").select("id", { count: "exact", head: true }).eq("market_id", m.id).eq("status", "interested"),
    ]);
    const sent = await sentLast24h(supabase, m.id, now);
    lines.push(
      `${m.name}${m.paused ? ` (PAUSED: ${m.paused_reason ?? ""})` : ""}\n  new leads: ${found ?? 0} · emails sent${s.dry_run ? " (dry run)" : ""}: ${sent} · replies: ${replies ?? 0} · drafts waiting for you: ${drafts ?? 0} · interested (total): ${interested ?? 0}`,
    );
  }
  const ok = await notifyOwner("Outreach daily summary", `Last 24 hours\n\n${lines.join("\n\n")}\n\nDry run is ${s.dry_run ? "ON (no business was contacted)" : "OFF"}.`, s.summary_email);
  if (ok) await supabase.from("settings").update({ last_summary_at: now.toISOString() }).eq("id", 1);
  return ok ? "sent" : "no mailbox set up";
}
