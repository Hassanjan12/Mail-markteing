import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ApproveAllButton, DraftEditor } from "@/components/ops";
import { skipDraft } from "../ops-actions";
import { createClient } from "@/lib/supabase/server";
import { getMarketFilter, marketIdsFor } from "@/lib/market";

export const maxDuration = 60; // "Rewrite with AI"

type Row = {
  id: string; kind: string; subject: string; body: string; variant: string | null;
  facts_used: { fact: string; source: string }[] | null;
  leads: { id: string; business_name: string; email: string; email_source_url: string | null; website_url: string | null; website_score: number | null; website_issues: { text: string }[] | null; language: string | null };
};

export default async function ReviewPage() {
  const supabase = await createClient();
  const { ids } = await marketIdsFor(supabase, await getMarketFilter());
  const { data, error } = ids.length
    ? await supabase
        .from("emails")
        .select("id, kind, subject, body, variant, facts_used, leads!inner(id, business_name, email, email_source_url, website_url, website_score, website_issues, language, priority_score, market_id)")
        .eq("approval_state", "draft")
        .in("leads.market_id", ids)
        .order("created_at", { ascending: true })
        .limit(30)
    : { data: [], error: null };
  const rows = (data ?? []) as unknown as Row[];

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Review Queue <span className="text-base font-normal text-slate-500">· {rows.length} waiting</span></h1>
      {error && <Card className="border-red-300 bg-red-50 text-sm text-red-700">{error.message} — run the latest migration.</Card>}
      <Card className="text-sm text-slate-600">
        Check each email: the facts on the right must be true, the language natural, and the STOP line kept.
        Approved emails are sent automatically within sending hours and daily limits.
      </Card>
      {rows.length > 1 && <ApproveAllButton ids={rows.map((r) => r.id)} />}
      {rows.length === 0 && <Card className="text-sm text-slate-600">Nothing to review. Press “Run everything now” on the Overview to write more.</Card>}
      {rows.map((r) => (
        <Card key={r.id} className="grid gap-4 lg:grid-cols-[1fr_280px]">
          <div className="space-y-2">
            <div className="flex flex-wrap items-baseline gap-2">
              <Link href={`/leads/${r.leads.id}`} className="font-semibold underline">{r.leads.business_name}</Link>
              <span className="text-xs text-slate-500">→ {r.leads.email} · {r.kind === "followup" ? "reminder" : "first email"} · {r.leads.language}{r.variant ? ` · variant ${r.variant}` : ""}</span>
            </div>
            <DraftEditor id={r.id} subject={r.subject} body={r.body} kind={r.kind} />
            <form action={skipDraft}>
              <input type="hidden" name="id" value={r.id} />
              <Button variant="ghost" size="sm" className="text-red-700">✕ Skip this business</Button>
            </form>
          </div>
          <aside className="space-y-3 text-xs text-slate-600">
            <div>
              <div className="font-semibold text-slate-800">Facts used — please verify</div>
              <ul className="mt-1 list-disc space-y-1 pl-4">
                {(r.facts_used ?? []).map((f, i) => <li key={i}>{f.fact} <span className="text-slate-400">({f.source.replace("_", " ")})</span></li>)}
              </ul>
            </div>
            <div>
              <div className="font-semibold text-slate-800">Site check: {r.leads.website_score ?? "–"}/100</div>
              <ul className="mt-1 list-disc pl-4">{(r.leads.website_issues ?? []).map((i, n) => <li key={n}>{i.text}</li>)}</ul>
            </div>
            <div className="space-x-2">
              {r.leads.website_url && <a className="text-blue-700 underline" href={r.leads.website_url} target="_blank" rel="noreferrer">website</a>}
              {r.leads.email_source_url && <a className="text-blue-700 underline" href={r.leads.email_source_url} target="_blank" rel="noreferrer">where the email was published</a>}
            </div>
          </aside>
        </Card>
      ))}
    </div>
  );
}
