"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getMarketFilter, marketIdsFor } from "@/lib/market";
import { runEnrichment } from "@/lib/enrich/enrich";

export type EnrichState = { ok?: string; error?: string } | null;

export async function enrichNow(): Promise<EnrichState> {
  const supabase = await createClient();
  const { ids } = await marketIdsFor(supabase, await getMarketFilter());
  try {
    const c = await runEnrichment(supabase, { limit: 8, budgetMs: 45_000, marketIds: ids });
    revalidatePath("/leads");
    if (c.processed + c.failed + c.notStarted === 0) return { ok: "Nothing to check: no leads waiting." };
    return { ok: `Checked ${c.processed}: ${c.withEmail} with email, ${c.noEmail} without${c.retry ? `, ${c.retry} will retry` : ""}${c.failed ? `, ${c.failed} failed` : ""}${c.notStarted ? `, ${c.notStarted} left for next time` : ""}.` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Check failed" };
  }
}
