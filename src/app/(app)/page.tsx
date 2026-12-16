import { Card } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { getMarketFilter } from "@/lib/market";

export default async function Overview() {
  const market = await getMarketFilter();
  const supabase = await createClient();
  const { data: markets, error: marketsError } = await supabase.from("markets").select("id, code, name, auto_approve, paused");
  const visible = (markets ?? []).filter((m) => market === "ALL" || m.code === market);
  const ids = visible.map((m) => m.id);
  const { count } = ids.length
    ? await supabase.from("leads").select("id", { count: "exact", head: true }).in("market_id", ids)
    : { count: 0 };
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Overview</h1>
      {marketsError && (
        <Card className="border-red-300 bg-red-50 text-sm text-red-700">
          Could not read markets: {marketsError.message}
        </Card>
      )}
      {!marketsError && (markets ?? []).length === 0 && (
        <Card className="border-amber-300 bg-amber-50 text-sm text-amber-800">
          No markets visible. Either seed.sql was not run, or your user is not in admin_users.
        </Card>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card><div className="text-sm text-slate-500">Leads found</div><div className="text-3xl font-semibold">{count ?? 0}</div></Card>
        {visible.map((m) => (
          <Card key={m.id}>
            <div className="text-sm text-slate-500">{m.name}</div>
            <div className="text-sm">Auto-approve: {m.auto_approve ? "on" : "off"}</div>
            <div className="text-sm">Sending: {m.paused ? "paused" : "enabled"}</div>
          </Card>
        ))}
      </div>
      <p className="text-sm text-slate-500">Stats, charts and the pipeline board arrive in Phase 8.</p>
    </div>
  );
}
