import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CampaignForm } from "@/components/campaign-form";
import { RunNowButton } from "@/components/run-now-button";
import { createClient } from "@/lib/supabase/server";
import { getMarketFilter, marketIdsFor } from "@/lib/market";
import { toggleCampaign } from "./actions";

export const maxDuration = 60; // "Run now" talks to Google and can take a while

export default async function CampaignsPage() {
  const supabase = await createClient();
  const filter = await getMarketFilter();
  const { data: allMarkets } = await supabase.from("markets").select("id, code, name").order("code", { ascending: false });
  const { ids } = await marketIdsFor(supabase, filter);
  const { data: campaigns, error: listError } = ids.length
    ? await supabase.from("campaigns").select("id, name, city, category, status, auto_run, max_new_per_run, last_run_at, last_run_counts, markets(code)").in("market_id", ids).order("created_at", { ascending: false })
    : { data: [], error: null };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Campaigns</h1>
      <CampaignForm markets={allMarkets ?? []} defaultCode={filter === "ALL" ? "RO" : filter} />
      {listError && (
        <Card className="border-red-300 bg-red-50 text-sm text-red-700">
          Could not load campaigns: {listError.message}. If it mentions a missing column, run supabase/migrations/0002_phase2.sql in the Supabase SQL editor.
        </Card>
      )}
      <div className="space-y-3">
        {(campaigns ?? []).length === 0 && <Card className="text-sm text-slate-600">No campaigns yet. Create one above.</Card>}
        {(campaigns ?? []).map((c) => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const code = (c as any).markets?.code;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const counts = c.last_run_counts as any;
          return (
            <Card key={c.id} className="space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-medium">{c.name} <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-xs">{code}</span></div>
                  <div className="text-sm text-slate-500">
                    {c.status === "active" ? "Active" : "Paused"} · {c.auto_run ? "scheduled" : "manual only"} · up to {c.max_new_per_run} per run
                  </div>
                  <div className="text-xs text-slate-500">
                    {c.last_run_at ? `Last run ${new Date(c.last_run_at).toLocaleString()}${counts ? `: ${counts.inserted} new, ${counts.duplicates} duplicates` : ""}` : "Never run"}
                  </div>
                </div>
                <RunNowButton campaignId={c.id} />
              </div>
              <div className="flex gap-2">
                <form action={toggleCampaign}>
                  <input type="hidden" name="campaign_id" value={c.id} />
                  <input type="hidden" name="field" value="auto_run" />
                  <input type="hidden" name="value" value={String(!c.auto_run)} />
                  <Button size="sm" variant="ghost">{c.auto_run ? "Remove from schedule" : "Add to schedule"}</Button>
                </form>
                <form action={toggleCampaign}>
                  <input type="hidden" name="campaign_id" value={c.id} />
                  <input type="hidden" name="field" value="paused" />
                  <input type="hidden" name="value" value={String(c.status === "active")} />
                  <Button size="sm" variant="ghost">{c.status === "active" ? "Pause" : "Resume"}</Button>
                </form>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
