import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { reclassify } from "../ops-actions";
import { createClient } from "@/lib/supabase/server";
import { getMarketFilter, marketIdsFor } from "@/lib/market";

const STYLE: Record<string, string> = {
  interested: "bg-green-100 text-green-800",
  question: "bg-blue-100 text-blue-800",
  not_interested: "bg-slate-100 text-slate-700",
  unsubscribe: "bg-amber-100 text-amber-800",
  complaint: "bg-red-100 text-red-800",
  auto_reply: "bg-slate-100 text-slate-500",
  bounce: "bg-red-50 text-red-700",
};
const OPTIONS = ["interested", "question", "not_interested", "unsubscribe", "auto_reply", "complaint"];

type Row = {
  id: string; subject: string; body: string; from_email: string | null; received_at: string; classification: string | null;
  classification_confidence: number | null; classified_by: string | null; summary: string | null;
  leads: { id: string; business_name: string } | null;
};

export default async function InboxPage() {
  const supabase = await createClient();
  const { ids } = await marketIdsFor(supabase, await getMarketFilter());
  const { data, error } = ids.length
    ? await supabase
        .from("emails")
        .select("id, subject, body, from_email, received_at, classification, classification_confidence, classified_by, summary, leads!inner(id, business_name, market_id)")
        .eq("kind", "inbound")
        .in("leads.market_id", ids)
        .order("received_at", { ascending: false })
        .limit(100)
    : { data: [], error: null };
  const rows = (data ?? []) as unknown as Row[];

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Inbox</h1>
      {error && <Card className="border-red-300 bg-red-50 text-sm text-red-700">{error.message}</Card>}
      <Card className="text-sm text-slate-600">
        Replies to your outreach, sorted by the AI. “STOP” replies are recognised by fixed rules first and the business is
        put on the opt-out list instantly. If a label is wrong, change it — the lead updates too. Answer people from your normal mailbox.
      </Card>
      {rows.length === 0 && <Card className="text-sm text-slate-600">No replies yet.</Card>}
      {rows.map((r) => (
        <Card key={r.id} className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className={`rounded px-2 py-0.5 text-xs font-medium ${STYLE[r.classification ?? ""] ?? "bg-slate-100"}`}>{(r.classification ?? "?").replace("_", " ")}</span>
            {r.leads && <Link className="font-semibold underline" href={`/leads/${r.leads.id}`}>{r.leads.business_name}</Link>}
            <span className="text-xs text-slate-500">{r.from_email} · {new Date(r.received_at).toLocaleString("en-GB")} · {r.classified_by === "ai" ? `AI ${Math.round((r.classification_confidence ?? 0) * 100)}%` : r.classified_by}</span>
          </div>
          {r.summary && <p className="text-sm">{r.summary}</p>}
          <details className="text-sm">
            <summary className="cursor-pointer text-slate-500">{r.subject || "(no subject)"} — show message</summary>
            <pre dir="auto" className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded bg-slate-50 p-3 font-sans text-xs">{r.body}</pre>
          </details>
          {r.classification !== "bounce" && (
            <form action={reclassify} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="id" value={r.id} />
              <select name="classification" defaultValue={r.classification ?? "question"} className="h-8 rounded-md border border-slate-300 px-2 text-sm">
                {OPTIONS.map((o) => <option key={o} value={o}>{o.replace("_", " ")}</option>)}
              </select>
              <Button size="sm" variant="outline">Change label</Button>
            </form>
          )}
        </Card>
      ))}
    </div>
  );
}
