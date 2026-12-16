import { Card } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { getMarketFilter, marketIdsFor } from "@/lib/market";

export default async function LeadsPage() {
  const supabase = await createClient();
  const filter = await getMarketFilter();
  const { ids } = await marketIdsFor(supabase, filter);
  const { data: leads, error: listError } = ids.length
    ? await supabase
        .from("leads")
        .select("id, business_name, category, city, website_url, website_host, rating, review_count, priority_score, status, markets(code)")
        .in("market_id", ids)
        .order("priority_score", { ascending: false })
        .limit(200)
    : { data: [], error: null };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Leads <span className="text-base font-normal text-slate-500">· top {leads?.length ?? 0} by priority</span></h1>
      {listError && (
        <Card className="border-red-300 bg-red-50 text-sm text-red-700">
          Could not load leads: {listError.message}. If it mentions a missing column, run supabase/migrations/0002_phase2.sql.
        </Card>
      )}
      {(leads ?? []).length === 0 ? (
        <Card className="text-sm text-slate-600">No leads yet. Create a campaign and press “Run now”.</Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
              <tr><th className="p-3">Business</th><th className="p-3">City</th><th className="p-3">Website</th><th className="p-3">Rating</th><th className="p-3">Priority</th><th className="p-3">Status</th></tr>
            </thead>
            <tbody>
              {leads!.map((l) => (
                <tr key={l.id} className="border-b border-slate-100">
                  <td className="p-3"><div className="font-medium">{l.business_name}</div><div className="text-xs text-slate-500">{l.category}</div></td>
                  <td className="p-3">{l.city}</td>
                  <td className="p-3">{l.website_host ?? <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">No website</span>}</td>
                  <td className="p-3">{l.rating ?? "–"}{l.review_count ? <span className="text-xs text-slate-500"> ({l.review_count})</span> : null}</td>
                  <td className="p-3 font-medium">{l.priority_score}</td>
                  <td className="p-3">{l.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
