import { Card } from "@/components/ui/card";
import { ActionForm, Field, inputCls } from "@/components/action-form";
import { addOptOut } from "../ops-actions";
import { createClient } from "@/lib/supabase/server";

export default async function OptOutsPage() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("suppression_list").select("id, email, domain, reason, created_at").order("created_at", { ascending: false }).limit(500);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Opt-outs <span className="text-base font-normal text-slate-500">· {data?.length ?? 0}</span></h1>
      <Card className="text-sm text-slate-600">
        Addresses and domains here are NEVER emailed, in both markets, forever. Replies with STOP, bounces and spam complaints are added automatically.
      </Card>
      <Card>
        <ActionForm action={addOptOut} submit="Add to opt-out list" className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Field label="Email or domain"><input name="value" placeholder="office@example.ro or example.ro" className={inputCls} /></Field>
          <Field label="Reason (optional)"><input name="reason" placeholder="asked by phone" className={inputCls} /></Field>
        </ActionForm>
      </Card>
      {error && <Card className="border-red-300 bg-red-50 text-sm text-red-700">{error.message}</Card>}
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Email / domain</th><th className="p-3">Reason</th><th className="p-3">Date</th></tr></thead>
          <tbody>
            {(data ?? []).map((r) => (
              <tr key={r.id} className="border-b border-slate-100"><td className="p-3">{r.email ?? `*@${r.domain}`}</td><td className="p-3">{r.reason}</td><td className="p-3 text-slate-500">{new Date(r.created_at).toLocaleDateString("en-GB")}</td></tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
