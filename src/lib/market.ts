import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

export type MarketFilter = "RO" | "LB" | "ALL";
export const MARKET_COOKIE = "market";

export async function getMarketFilter(): Promise<MarketFilter> {
  const v = (await cookies()).get(MARKET_COOKIE)?.value;
  return v === "RO" || v === "LB" ? v : "ALL";
}

/** Market ids matching the current RO | LB | ALL filter (RLS applies to the given client). */
export async function marketIdsFor(supabase: SupabaseClient, filter: MarketFilter) {
  const { data } = await supabase.from("markets").select("id, code, name");
  const markets = (data ?? []).filter((m) => filter === "ALL" || m.code === filter);
  return { markets, ids: markets.map((m) => m.id as string) };
}
