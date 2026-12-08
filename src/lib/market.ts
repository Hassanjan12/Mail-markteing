import { cookies } from "next/headers";

export type MarketFilter = "RO" | "LB" | "ALL";
export const MARKET_COOKIE = "market";

export async function getMarketFilter(): Promise<MarketFilter> {
  const v = (await cookies()).get(MARKET_COOKIE)?.value;
  return v === "RO" || v === "LB" ? v : "ALL";
}
