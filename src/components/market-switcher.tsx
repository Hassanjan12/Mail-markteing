import { setMarket } from "@/app/actions";
import { cn } from "@/lib/utils";
import type { MarketFilter } from "@/lib/market";

const options: { value: MarketFilter; label: string }[] = [
  { value: "RO", label: "Romania" },
  { value: "LB", label: "Lebanon" },
  { value: "ALL", label: "All" },
];

export function MarketSwitcher({ current }: { current: MarketFilter }) {
  return (
    <form action={setMarket} className="inline-flex rounded-md border border-slate-300 bg-white p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          name="market"
          value={o.value}
          className={cn(
            "rounded px-3 py-1 text-sm",
            current === o.value ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100",
          )}
        >
          {o.label}
        </button>
      ))}
    </form>
  );
}
