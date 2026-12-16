"use client";

import { useActionState } from "react";
import { createCampaign } from "@/app/(app)/campaigns/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { CATEGORY_PRESETS } from "@/lib/leads-utils";

export function CampaignForm({ markets, defaultCode }: { markets: { id: string; code: string; name: string }[]; defaultCode: string }) {
  const [state, action, pending] = useActionState(createCampaign, null);
  const defaultId = markets.find((m) => m.code === defaultCode)?.id ?? markets[0]?.id;
  return (
    <Card>
      <h2 className="mb-3 text-lg font-semibold">New campaign</h2>
      <form action={action} className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">Market
          <select name="market_id" defaultValue={defaultId} className="mt-1 h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm">
            {markets.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
        <label className="text-sm">City
          <Input name="city" placeholder="Bucharest / Beirut" required className="mt-1" />
        </label>
        <label className="text-sm">Category
          <Input name="category" list="categories" placeholder="dentist" required className="mt-1" />
          <datalist id="categories">{CATEGORY_PRESETS.map((c) => <option key={c} value={c} />)}</datalist>
        </label>
        <label className="text-sm">New businesses per run (max 100)
          <Input name="max_new_per_run" type="number" min={1} max={100} defaultValue={20} className="mt-1" />
        </label>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" name="auto_run" /> Include in the scheduled daily run
        </label>
        {state?.error && <p className="text-sm text-red-600 sm:col-span-2">{state.error}</p>}
        {state?.ok && <p className="text-sm text-green-700 sm:col-span-2">{state.ok}</p>}
        <Button type="submit" disabled={pending} className="sm:col-span-2">{pending ? "Saving…" : "Create campaign"}</Button>
      </form>
    </Card>
  );
}
