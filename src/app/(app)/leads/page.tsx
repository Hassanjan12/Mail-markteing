import Link from "next/link";
import { Card } from "@/components/ui/card";
import { EnrichButton } from "@/components/enrich-button";
import { createClient } from "@/lib/supabase/server";
import { getMarketFilter, marketIdsFor } from "@/lib/market";
import { normalizeHost } from "@/lib/leads-utils";

export const maxDuration = 60; // "Check websites" visits several sites

const STATUS_STYLE: Record<string, string> = {
  found: "bg-slate-100 text-slate-700",
  enriched: "bg-green-100 text-green-800",
  no_email: "bg-amber-100 text-amber-800",
  draft_ready: "bg-blue-100 text-blue-800",
  approved: "bg-blue-100 text-blue-800",
  sent: "bg-indigo-100 text-indigo-800",
  interested: "bg-green-200 text-green-900",
  question: "bg-blue-100 text-blue-800",
  opted_out: "bg-red-100 text-red-800",
  bounced: "bg-red-100 text-red-800",
  won: "bg-green-300 text-green-900",
};

function scoreStyle(score: number | null) {
  if (score == null) return "text-slate-400";
  if (score < 50) return "text-red-600 font-semibold";
  if (score < 75) return "text-amber-700";
  return "text-green-700";
}

export default async function LeadsPage() {
  const supabase = await createClient();
  const filter = await getMarketFilter();
  const { ids } = await marketIdsFor(supabase, filter);
  const [{ data: leads, error: listError }, { count: waiting }] = ids.length
    ? await Promise.all([
        supabase
          .from("leads")
          .select("id, business_name, category, city, website_url, website_score, website_issues, email, email_source_url, rating, review_count, priority_score, status")
          .in("market_id", ids)
          .order("priority_score", { ascending: false })
          .limit(200),
        supabase.from("leads").select("id", { count: "exact", head: true }).in("market_id", ids).eq("status", "found").lt("enrich_attempts", 3),
      ])
    : [{ data: [], error: null }, { count: 0 }];

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Leads <span className="text-base font-normal text-slate-500">· top {leads?.length ?? 0} by priority</span></h1>
      {listError && (
        <Card className="border-red-300 bg-red-50 text-sm text-red-700">
          Could not load leads: {listError.message}. If it mentions a missing column, run the latest file in supabase/migrations.
        </Card>
      )}
      <Card className="space-y-2">
        <p className="text-sm text-slate-600">
          {waiting ?? 0} lead(s) waiting. This visits each website politely (respects robots.txt), scores it, and keeps only an
          email the business published itself. Personal emails of named people are never kept.
        </p>
        <EnrichButton waiting={waiting ?? 0} />
      </Card>
      {(leads ?? []).length === 0 ? (
        <Card className="text-sm text-slate-600">No leads yet. Create a campaign and press “Run now”.</Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="p-3">Business</th><th className="p-3">Website</th><th className="p-3">Site score</th>
                <th className="p-3">Email</th><th className="p-3">Rating</th><th className="p-3">Priority</th><th className="p-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {leads!.map((l) => {
                const issues = Array.isArray(l.website_issues) ? (l.website_issues as { text: string }[]) : [];
                const host = normalizeHost(l.website_url);
                return (
                  <tr key={l.id} className="border-b border-slate-100 align-top">
                    <td className="p-3"><Link href={`/leads/${l.id}`} className="font-medium underline">{l.business_name}</Link><div className="text-xs text-slate-500">{l.category} · {l.city}</div></td>
                    <td className="p-3">
                      {host ? <a href={l.website_url!} target="_blank" rel="noreferrer" className="text-blue-700 underline">{host}</a>
                        : <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">No website</span>}
                    </td>
                    <td className="p-3">
                      <div className={scoreStyle(l.website_score)}>{l.website_score ?? "–"}</div>
                      {issues.length > 0 && (
                        <details className="text-xs text-slate-600"><summary className="cursor-pointer">{issues.length} issue(s)</summary>
                          <ul className="mt-1 list-disc pl-4">{issues.map((i, n) => <li key={n}>{i.text}</li>)}</ul>
                        </details>
                      )}
                    </td>
                    <td className="p-3">
                      {l.email ? (
                        <div><div>{l.email}</div>{l.email_source_url && <a href={l.email_source_url} target="_blank" rel="noreferrer" className="text-xs text-blue-700 underline">source</a>}</div>
                      ) : <span className="text-slate-400">–</span>}
                    </td>
                    <td className="p-3">{l.rating ?? "–"}{l.review_count ? <span className="text-xs text-slate-500"> ({l.review_count})</span> : null}</td>
                    <td className="p-3 font-medium">{l.priority_score}</td>
                    <td className="p-3"><span className={`rounded px-1.5 py-0.5 text-xs ${STATUS_STYLE[l.status] ?? "bg-slate-100"}`}>{l.status.replace(/_/g, " ")}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
