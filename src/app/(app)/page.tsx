import Link from "next/link";
import { Card } from "@/components/ui/card";
import { RunEverythingButton } from "@/components/ops";
import { createClient } from "@/lib/supabase/server";
import { getMarketFilter } from "@/lib/market";
import { settingsProblems, mailboxFor, type Settings } from "@/lib/config";

export const maxDuration = 60; // "Run everything now"

const STAGES: { key: string; label: string; statuses: string[] }[] = [
  { key: "found", label: "Found", statuses: [] }, // all leads
  { key: "email", label: "With email", statuses: ["enriched", "draft_ready", "approved", "sent", "replied", "interested", "question", "not_interested", "opted_out", "bounced", "followup_sent", "closed_no_reply", "demo_in_progress", "won", "lost"] },
  { key: "sent", label: "Contacted", statuses: ["sent", "replied", "interested", "question", "not_interested", "opted_out", "followup_sent", "closed_no_reply", "demo_in_progress", "won", "lost"] },
  { key: "replied", label: "Replied", statuses: ["replied", "interested", "question", "not_interested", "opted_out", "demo_in_progress", "won"] },
  { key: "interested", label: "Interested", statuses: ["interested", "demo_in_progress", "won"] },
  { key: "won", label: "Won", statuses: ["won"] },
];

export default async function Overview() {
  const filter = await getMarketFilter();
  const supabase = await createClient();
  const [{ data: markets, error: marketsError }, { data: settings }] = await Promise.all([
    supabase.from("markets").select("id, code, name, auto_approve, autopilot, paused, paused_reason"),
    supabase.from("settings").select("*").eq("id", 1).single(),
  ]);
  const visible = (markets ?? []).filter((m) => filter === "ALL" || m.code === filter);

  const perMarket = await Promise.all(
    visible.map(async (m) => {
      const counts = await Promise.all(
        STAGES.map(async (s) => {
          let q = supabase.from("leads").select("id", { count: "exact", head: true }).eq("market_id", m.id);
          if (s.statuses.length) q = q.in("status", s.statuses);
          return (await q).count ?? 0;
        }),
      );
      const { count: drafts } = await supabase.from("emails").select("id, leads!inner(market_id)", { count: "exact", head: true }).eq("leads.market_id", m.id).eq("approval_state", "draft");
      return { m, counts, drafts: drafts ?? 0 };
    }),
  );

  const s = settings as Settings | null;
  const problems = s ? settingsProblems(s) : [];
  const noMailbox = visible.filter((m) => !mailboxFor(m.code)).map((m) => m.code);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Overview</h1>
      {marketsError && <Card className="border-red-300 bg-red-50 text-sm text-red-700">Could not read markets: {marketsError.message}</Card>}
      {!marketsError && (markets ?? []).length === 0 && (
        <Card className="border-amber-300 bg-amber-50 text-sm text-amber-800">No markets visible. Either seed.sql was not run, or your user is not in admin_users.</Card>
      )}

      {(problems.length > 0 || noMailbox.length > 0) && (
        <Card className="space-y-1 border-amber-300 bg-amber-50 text-sm text-amber-900">
          <div className="font-semibold">To finish setup:</div>
          {problems.map((p) => <div key={p}>• Add {p}</div>)}
          {noMailbox.length > 0 && <div>• Mailbox for {noMailbox.join(", ")} (MAIL_*_ variables in Vercel) — until then only the dry run works</div>}
          <Link href="/settings" className="underline">Open Settings</Link>
        </Card>
      )}
      {visible.filter((m) => m.paused).map((m) => (
        <Card key={m.id} className="border-red-300 bg-red-50 text-sm text-red-800">{m.name} is PAUSED: {m.paused_reason ?? "by you"}</Card>
      ))}

      <Card className="space-y-2">
        <RunEverythingButton dryRun={s?.dry_run ?? true} />
      </Card>

      {perMarket.map(({ m, counts, drafts }) => (
        <Card key={m.id} className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold">{m.name}</h2>
            <span className="text-xs text-slate-500">Autopilot {m.autopilot ? "ON" : "off"} · Auto-approve {m.auto_approve ? "ON" : "off"}</span>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {STAGES.map((st, i) => (
              <div key={st.key} className="rounded-md bg-slate-50 p-2 text-center">
                <div className="text-xl font-semibold">{counts[i]}</div>
                <div className="text-xs text-slate-500">{st.label}</div>
              </div>
            ))}
          </div>
          <div className="text-sm text-slate-600">
            Reply rate: {counts[2] ? Math.round((counts[3] / counts[2]) * 100) : 0}% ·{" "}
            {drafts > 0 ? <Link href="/review" className="font-medium text-blue-700 underline">{drafts} email(s) waiting for your review</Link> : "no drafts waiting"}
          </div>
        </Card>
      ))}
    </div>
  );
}
