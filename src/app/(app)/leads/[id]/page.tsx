import Link from "next/link";
import { notFound } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ActionForm, Field, areaCls, inputCls } from "@/components/action-form";
import { deleteLead, updateLead } from "../../ops-actions";
import { createClient } from "@/lib/supabase/server";

const MANUAL = ["interested", "question", "demo_in_progress", "won", "lost", "not_interested", "opted_out"];

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: lead } = await supabase.from("leads").select("*").eq("id", id).maybeSingle();
  if (!lead) notFound();
  const [{ data: emails }, { data: log }] = await Promise.all([
    supabase.from("emails").select("id, kind, approval_state, subject, body, sent_at, received_at, dry_run_sent_at, classification, summary, error, created_at").eq("lead_id", id).order("created_at"),
    supabase.from("activity_log").select("action, details, created_at").eq("lead_id", id).order("created_at", { ascending: false }).limit(30),
  ]);

  return (
    <div className="space-y-4">
      <Link href="/leads" className="text-sm text-blue-700 underline">← Leads</Link>
      <h1 className="text-2xl font-semibold">{lead.business_name}</h1>
      <Card className="grid gap-1 text-sm sm:grid-cols-2">
        <div>Status: <b>{String(lead.status).replace(/_/g, " ")}</b></div>
        <div>Category: {lead.category} · {lead.city}</div>
        <div>Email: {lead.email ?? "–"} {lead.email_source_url && <a className="text-blue-700 underline" href={lead.email_source_url} target="_blank" rel="noreferrer">(source, {lead.email_found_at ? new Date(lead.email_found_at).toLocaleDateString("en-GB") : ""})</a>}</div>
        <div>Website: {lead.website_url ? <a className="text-blue-700 underline" href={lead.website_url} target="_blank" rel="noreferrer">{lead.website_url}</a> : "none"} · score {lead.website_score ?? "–"}</div>
        <div>Phone: {lead.phone ?? "–"}</div>
        <div>Rating: {lead.rating ?? "–"} ({lead.review_count ?? 0})</div>
        {lead.business_profile?.summary && <div className="sm:col-span-2 text-slate-600">{lead.business_profile.summary}</div>}
      </Card>

      <Card>
        <ActionForm action={updateLead} submit="Save">
          <input type="hidden" name="id" value={lead.id} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Change status">
              <select name="status" defaultValue="" className={inputCls}>
                <option value="">(keep: {String(lead.status).replace(/_/g, " ")})</option>
                {MANUAL.map((s) => <option key={s} value={s}>{s.replace(/_/g, " ")}</option>)}
              </select>
            </Field>
            <Field label="Demo link"><input name="demo_url" defaultValue={lead.demo_url ?? ""} className={inputCls} /></Field>
          </div>
          <Field label="Notes"><textarea name="notes" rows={3} defaultValue={lead.notes ?? ""} className={areaCls} /></Field>
        </ActionForm>
      </Card>

      <h2 className="font-semibold">Emails</h2>
      {(emails ?? []).length === 0 && <Card className="text-sm text-slate-600">No emails yet.</Card>}
      {(emails ?? []).map((e) => (
        <Card key={e.id} className={e.kind === "inbound" ? "space-y-1 border-blue-200 bg-blue-50/40 text-sm" : "space-y-1 text-sm"}>
          <div className="text-xs text-slate-500">
            {e.kind === "inbound" ? `Reply · ${e.classification ?? ""}` : `${e.kind} · ${e.approval_state}`}
            {e.sent_at && ` · sent ${new Date(e.sent_at).toLocaleString("en-GB")}`}
            {e.dry_run_sent_at && !e.sent_at && ` · dry run ${new Date(e.dry_run_sent_at).toLocaleString("en-GB")}`}
            {e.received_at && ` · received ${new Date(e.received_at).toLocaleString("en-GB")}`}
            {e.error && <span className="text-red-600"> · {e.error}</span>}
          </div>
          <div className="font-medium">{e.subject}</div>
          {e.summary && <div className="text-slate-600">{e.summary}</div>}
          <pre dir="auto" className="whitespace-pre-wrap font-sans text-sm">{e.body}</pre>
        </Card>
      ))}

      <details className="text-sm">
        <summary className="cursor-pointer font-semibold">History</summary>
        <ul className="mt-2 space-y-1 text-xs text-slate-600">
          {(log ?? []).map((l, i) => <li key={i}>{new Date(l.created_at).toLocaleString("en-GB")} · {l.action} {JSON.stringify(l.details)}</li>)}
        </ul>
      </details>

      <Card className="space-y-3 text-sm">
        <div className="font-semibold">Privacy</div>
        <a href={`/api/leads/${lead.id}/export`} className="text-blue-700 underline">Download all data about this business (JSON)</a>
        <form action={deleteLead} className="space-y-2">
          <input type="hidden" name="id" value={lead.id} />
          <label className="flex gap-2"><input type="checkbox" name="keep_optout" defaultChecked /> Keep their email on the opt-out list (so they are never contacted again)</label>
          <Button variant="outline" className="border-red-300 text-red-700">Delete all data about this business</Button>
        </form>
      </Card>
    </div>
  );
}
