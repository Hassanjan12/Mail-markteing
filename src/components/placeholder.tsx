import { Card } from "@/components/ui/card";
import { getMarketFilter } from "@/lib/market";

const names = { RO: "Romania", LB: "Lebanon", ALL: "All markets" };

export async function Placeholder({ title, phase }: { title: string; phase: string }) {
  const market = await getMarketFilter();
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{title} <span className="text-base font-normal text-slate-500">· {names[market]}</span></h1>
      <Card className="text-sm text-slate-600">This page is built in {phase}.</Card>
    </div>
  );
}
