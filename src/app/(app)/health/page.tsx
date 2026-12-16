import { Card } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { daysAgoIso, inSendWindow, mailboxFor, type Market } from "@/lib/config";
import { sentLast24h } from "@/lib/mail/send";

export default async function HealthPage() {
  const supabase = await createClient();
  const [{ data: markets }, { data: runs }, { data: settings }] = await Promise.all([
    supabase.from("markets").select("*").order("code"),
    supabase.from("job_runs").select("id, job_name, started_at, finished_at, status, counts, error").order("started_at", { ascending: false }).limit(40),
    supabase.from("settings").select("dry_run").eq("id", 1).single(),
  ]);
  const since = daysAgoIso(30);
  const stats = await Promise.all(
    ((markets ?? []) as Market[]).map(async (m) => {
      const [sent24, { count: sent30 }, { count: bounced }] = await Promise.all([
        sentLast24h(supabase, m.id),
        supabase.from("emails").select("id, leads!inner(market_id)", { count: "exact", head: true }).eq("leads.market_id", m.id).gte("sent_at", since).in("kind", ["initial", "followup"]),
        supabase.from("leads").select("id", { count: "exact", head: true }).eq("market_id", m.id).eq("status", "bounced").gte("updated_at", since),
      ]);
      return { m, sent24, sent30: sent30 ?? 0, bounced: bounced ?? 0 };
    }),
  );

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">System Health</h1>
      <Card className={settings?.dry_run ? "border-green-300 bg-green-50 text-sm" : "border-amber-300 bg-amber-50 text-sm"}>
        Dry run is <b>{settings?.dry_run ? "ON — no business is contacted" : "OFF — emails go to real businesses"}</b>.
      </Card>
      <div className="grid gap-4 sm:grid-cols-2">
        {stats.map(({ m, sent24, sent30, bounced }) => {
          const rate = sent30 ? (bounced / sent30) * 100 : 0;
          const mb = mailboxFor(m.code);
          return (
            <Card key={m.id} className={m.paused ? "space-y-1 border-red-300 text-sm" : "space-y-1 text-sm"}>
              <div className="font-semibold">{m.name}</div>
              {m.paused && <div className="rounded bg-red-50 p-2 text-red-700">PAUSED: {m.paused_reason ?? "by you"} (resume in Settings)</div>}
              <div>Sent last 24 h: {sent24} / {m.daily_send_limit}</div>
              <div>Bounce rate (30 days): <span className={rate > 5 ? "font-semibold text-red-600" : ""}>{rate.toFixed(1)}%</span> ({bounced}/{sent30}) — brake at 5%</div>
              <div>Sending window now: {inSendWindow(m) ? "open" : "closed"} ({m.send_hours_start}:00–{m.send_hours_end}:00 Mon–Fri, {m.timezone})</div>
              <div>Autopilot: {m.autopilot ? "ON" : "off"} · Auto-approve: {m.auto_approve ? "ON" : "off"}</div>
              <div>Mailbox: {mb ? `${mb.from}${mb.imap ? "" : " (no IMAP: replies not read)"}` : "not set up"}</div>
            </Card>
          );
        })}
      </div>
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="border-b bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Job</th><th className="p-3">Started</th><th className="p-3">Result</th><th className="p-3">Details</th></tr></thead>
          <tbody>
            {(runs ?? []).map((r) => (
              <tr key={r.id} className="border-b border-slate-100 align-top">
                <td className="p-3 font-medium">{r.job_name}</td>
                <td className="p-3 text-slate-500">{new Date(r.started_at).toLocaleString("en-GB")}</td>
                <td className={`p-3 ${r.status === "error" ? "text-red-600" : r.status === "running" ? "text-amber-700" : "text-green-700"}`}>{r.status}</td>
                <td className="p-3 text-xs text-slate-600"><code className="break-all">{r.error ?? JSON.stringify(r.counts)}</code></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
