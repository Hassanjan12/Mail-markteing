"use client";

import { useActionState } from "react";
import { runNow } from "@/app/(app)/campaigns/actions";
import { Button } from "@/components/ui/button";

export function RunNowButton({ campaignId }: { campaignId: string }) {
  const [state, action, pending] = useActionState(runNow, null);
  return (
    <form action={action} className="space-y-1">
      <input type="hidden" name="campaign_id" value={campaignId} />
      <Button size="sm" variant="outline" disabled={pending}>{pending ? "Searching…" : "Run now"}</Button>
      {state?.ok && <p className="text-xs text-green-700">{state.ok}</p>}
      {state?.error && <p className="text-xs text-red-600">{state.error}</p>}
    </form>
  );
}
