import { logout } from "@/app/actions";
import { Sidebar } from "@/components/sidebar";
import { MarketSwitcher } from "@/components/market-switcher";
import { Button } from "@/components/ui/button";
import { getMarketFilter } from "@/lib/market";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const market = await getMarketFilter();
  return (
    <div className="min-h-screen bg-slate-50 md:grid md:grid-cols-[220px_1fr]">
      <aside className="border-b border-slate-200 bg-white md:border-b-0 md:border-r">
        <div className="hidden px-5 py-4 text-lg font-semibold md:block">Outreach Engine</div>
        <Sidebar />
      </aside>
      <div>
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
          <MarketSwitcher current={market} />
          <form action={logout}>
            <Button variant="ghost" size="sm">Sign out</Button>
          </form>
        </header>
        <main className="p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
