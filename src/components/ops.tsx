"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { approveAll, regenerateDraft, runEverything, saveDraft, sendReminders } from "@/app/(app)/ops-actions";

type R = { ok?: string; error?: string; lines?: string[] } | null;

export function Result({ state }: { state: R }) {
  if (!state) return null;
  return (
    <div className="space-y-0.5 text-sm">
      {state.ok && <p className="text-green-700">{state.ok}</p>}
      {state.error && <p className="text-red-600">{state.error}</p>}
      {state.lines?.map((l, i) => <p key={i} className={l.includes("⚠") ? "text-red-600" : "text-slate-700"}>• {l}</p>)}
    </div>
  );
}

export function RunEverythingButton({ dryRun }: { dryRun: boolean }) {
  const [state, action, pending] = useActionState<R>(runEverything, null);
  return (
    <form action={action} className="space-y-2">
      <Button className="h-12 w-full text-base sm:w-auto sm:px-8" disabled={pending}>
        {pending ? "Working… (up to 1 minute)" : "▶ Run everything now"}
      </Button>
      <p className="text-xs text-slate-500">
        Reads replies → checks websites → writes emails → sends approved ones (within hours and limits).
        {dryRun ? " Dry run is ON: nobody is really emailed." : " Dry run is OFF: approved emails go to real businesses."}
      </p>
      <Result state={state} />
    </form>
  );
}

export function DraftEditor({ id, subject, body, kind }: { id: string; subject: string; body: string; kind: string }) {
  const [state, action, pending] = useActionState<R, FormData>(saveDraft, null);
  const [rstate, raction, rpending] = useActionState<R, FormData>(regenerateDraft, null);
  return (
    <div className="space-y-2">
      <form action={action} className="space-y-2">
        <input type="hidden" name="id" value={id} />
        <input name="subject" defaultValue={subject} className="h-9 w-full rounded-md border border-slate-300 px-3 text-sm" />
        <textarea name="body" defaultValue={body} rows={12} dir="auto" className="w-full rounded-md border border-slate-300 p-3 text-sm leading-relaxed" />
        <div className="flex flex-wrap gap-2">
          <Button name="intent" value="approve" disabled={pending}>✓ Approve</Button>
          <Button name="intent" value="save" variant="outline" disabled={pending}>Save edits</Button>
        </div>
        <Result state={state} />
      </form>
      {kind === "initial" && (
        <form action={raction}>
          <input type="hidden" name="id" value={id} />
          <Button variant="ghost" size="sm" disabled={rpending}>{rpending ? "Rewriting…" : "↻ Rewrite with AI"}</Button>
          <Result state={rstate} />
        </form>
      )}
    </div>
  );
}

export function ApproveAllButton({ ids }: { ids: string[] }) {
  const [state, action, pending] = useActionState<R, FormData>(approveAll, null);
  return (
    <form
      action={action}
      onSubmit={(e) => { if (!confirm(`Approve all ${ids.length} emails shown without reading them one by one?`)) e.preventDefault(); }}
      className="space-y-1"
    >
      {ids.map((id) => <input key={id} type="hidden" name="ids" value={id} />)}
      <Button variant="outline" disabled={pending || !ids.length}>Approve all {ids.length} shown</Button>
      <Result state={state} />
    </form>
  );
}

export function ReminderForm({ leads }: { leads: { id: string; name: string; email: string; sentAt: string }[] }) {
  const [state, action, pending] = useActionState<R, FormData>(sendReminders, null);
  const [checked, setChecked] = useState<Set<string>>(() => new Set(leads.map((l) => l.id)));
  const toggle = (id: string) => setChecked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <form action={action} className="space-y-3">
      <ul className="divide-y divide-slate-100 rounded-md border border-slate-200 bg-white">
        {leads.map((l) => (
          <li key={l.id} className="flex items-center gap-3 p-3 text-sm">
            <input type="checkbox" name="lead_ids" value={l.id} checked={checked.has(l.id)} onChange={() => toggle(l.id)} className="h-5 w-5" />
            <div className="min-w-0"><div className="font-medium">{l.name}</div><div className="truncate text-xs text-slate-500">{l.email} · first email {l.sentAt}</div></div>
          </li>
        ))}
      </ul>
      <Button className="h-11" disabled={pending || checked.size === 0}>
        {pending ? "Writing reminders…" : `Send the one reminder to ${checked.size} selected`}
      </Button>
      <p className="text-xs text-slate-500">Each business gets at most this ONE reminder, as a reply in the same thread. Never a third email.</p>
      <Result state={state} />
    </form>
  );
}
