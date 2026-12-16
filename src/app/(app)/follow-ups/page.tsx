import { Card } from "@/components/ui/card";
import { ReminderForm } from "@/components/ops";
import { createClient } from "@/lib/supabase/server";
import { daysAgoIso } from "@/lib/config";
import { getMarketFilter, marketIdsFor } from "@/lib/market";

export const maxDuration = 60; // writing reminders with AI

export default async function FollowUpsPage() {
  const supabase = await createClient();
  const { ids } = await marketIdsFor(supabase, await getMarketFilter());
  const { data: s } = await supabase.from("settings").select("followup_after_days").eq("id", 1).single();
  const days = s?.followup_after_days ?? 28;
  const cutoff = daysAgoIso(days);

  // Eligible: first email sent long enough ago, still status "sent" (no reply, not opted out), no reminder yet.
  const { data, error } = ids.length
    ? await supabase
        .from("leads")
        .select("id, business_name, email, first_sent_at, emails(kind)")
        .in("market_id", ids)
        .eq("status", "sent")
        .lt("first_sent_at", cutoff)
        .order("first_sent_at", { ascending: true })
        .limit(60)
    : { data: [], error: null };
  const eligible = (data ?? []).filter((l) => !(l.emails as { kind: string }[]).some((e) => e.kind === "inbound" || e.kind === "followup"));

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Follow-ups</h1>
      {error && <Card className="border-red-300 bg-red-50 text-sm text-red-700">{error.message}</Card>}
      <Card className="text-sm text-slate-600">
        Businesses that got your first email more than {days} days ago and never answered. Untick anyone you don’t want to remind.
        The reminder goes out within sending hours and limits. After it, no more emails: they are closed automatically if they don’t answer.
      </Card>
      {eligible.length === 0 ? (
        <Card className="text-sm text-slate-600">Nobody is due for a reminder right now.</Card>
      ) : (
        <ReminderForm leads={eligible.map((l) => ({ id: l.id, name: l.business_name, email: l.email ?? "", sentAt: new Date(l.first_sent_at!).toLocaleDateString("en-GB") }))} />
      )}
    </div>
  );
}
