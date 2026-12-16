import { Card } from "@/components/ui/card";
import { ActionForm, Field, areaCls, inputCls } from "@/components/action-form";
import { saveMarket, saveSettings } from "../ops-actions";
import { createClient } from "@/lib/supabase/server";
import { mailboxFor, type Market, type Settings } from "@/lib/config";

export default async function SettingsPage() {
  const supabase = await createClient();
  const [{ data: s, error }, { data: markets }] = await Promise.all([
    supabase.from("settings").select("*").eq("id", 1).single(),
    supabase.from("markets").select("*").order("code"),
  ]);
  if (error || !s) return <Card className="border-red-300 bg-red-50 text-sm text-red-700">Could not load settings: {error?.message}. Run the latest migration.</Card>;
  const st = s as Settings;
  const examples = Array.isArray(st.example_emails) ? (st.example_emails as string[]).join("\n---\n") : "";

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Settings</h1>

      <Card className="space-y-2 text-sm">
        <h2 className="font-semibold">Connections (set in Vercel → Environment Variables)</h2>
        <ul className="space-y-1">
          <li>{process.env.ANTHROPIC_API_KEY ? "✅" : "❌"} ANTHROPIC_API_KEY (writes the emails)</li>
          <li>{process.env.CRON_SECRET ? "✅" : "❌"} CRON_SECRET (autopilot schedule)</li>
          {(["RO", "LB"] as const).map((c) => {
            const mb = mailboxFor(c);
            return <li key={c}>{mb ? "✅" : "❌"} Mailbox {c}: {mb ? `${mb.from} (sending ✅, replies ${mb.imap ? "✅" : "❌ no IMAP"})` : `MAIL_${c}_SMTP_HOST, MAIL_${c}_USER, MAIL_${c}_PASS, MAIL_${c}_IMAP_HOST`}</li>;
          })}
        </ul>
      </Card>

      <Card>
        <ActionForm action={saveSettings} submit="Save settings">
          <label className={`flex items-start gap-3 rounded-md border p-3 text-sm ${st.dry_run ? "border-green-300 bg-green-50" : "border-red-300 bg-red-50"}`}>
            <input type="checkbox" name="dry_run" defaultChecked={st.dry_run} className="mt-0.5 h-5 w-5" />
            <span><b>Dry run (test mode)</b> — when ticked, NO business is emailed. Approved emails go only to your test address below.
              Untick only after you checked ~20 emails and a lawyer confirmed the setup.</span>
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Sender name (your real name)"><input name="sender_name" defaultValue={st.sender_name ?? ""} className={inputCls} /></Field>
            <Field label="Studio / business name"><input name="studio_name" defaultValue={st.studio_name ?? ""} className={inputCls} /></Field>
          </div>
          <Field label="Signature" hint="Your real name, phone, website/address. Required by law in every email. Added under every email automatically.">
            <textarea name="signature" rows={4} defaultValue={st.signature ?? ""} className={areaCls} />
          </Field>
          <Field label="Style guide" hint="How you like to write: tone, things to avoid, what the demo includes, prices policy…">
            <textarea name="style_guide" rows={4} defaultValue={st.style_guide ?? ""} className={areaCls} />
          </Field>
          <Field label="Example emails (3–5, separate with a line of ---)" hint="The AI matches their tone. Never copied word for word.">
            <textarea name="examples" rows={6} defaultValue={examples} dir="auto" className={areaCls} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Test email (dry run previews go here)"><input name="test_email" type="email" defaultValue={st.test_email ?? ""} className={inputCls} /></Field>
            <Field label="Summary email (daily summary + interested replies)"><input name="summary_email" type="email" defaultValue={st.summary_email ?? ""} className={inputCls} /></Field>
            <Field label="Booking link (optional)"><input name="booking_url" defaultValue={st.booking_url ?? ""} className={inputCls} /></Field>
            <Field label="AI model" hint="Leave empty for the default (claude-opus-5-5)."><input name="claude_model" defaultValue={st.claude_model ?? ""} className={inputCls} /></Field>
            <Field label="Reminder after (days)"><input name="followup_after_days" type="number" min={14} max={120} defaultValue={st.followup_after_days} className={inputCls} /></Field>
            <Field label="Delete non-responding leads after (months)"><input name="retention_months" type="number" min={1} max={36} defaultValue={st.retention_months} className={inputCls} /></Field>
          </div>
        </ActionForm>
      </Card>

      {((markets ?? []) as Market[]).map((m) => (
        <Card key={m.id}>
          <h2 className="mb-3 font-semibold">{m.name} <span className="text-sm font-normal text-slate-500">({m.timezone})</span></h2>
          {m.paused && <p className="mb-3 rounded bg-red-50 p-2 text-sm text-red-700">Paused: {m.paused_reason ?? "by you"}. Untick “Paused” to resume.</p>}
          <ActionForm action={saveMarket} submit={`Save ${m.code}`}>
            <input type="hidden" name="id" value={m.id} />
            <div className="grid grid-cols-3 gap-3">
              <Field label="Send from (hour)"><input name="send_hours_start" type="number" min={0} max={23} defaultValue={m.send_hours_start} className={inputCls} /></Field>
              <Field label="Until (hour)"><input name="send_hours_end" type="number" min={1} max={24} defaultValue={m.send_hours_end} className={inputCls} /></Field>
              <Field label="Max per day"><input name="daily_send_limit" type="number" min={1} max={100} defaultValue={m.daily_send_limit} className={inputCls} /></Field>
            </div>
            <div className="space-y-2 text-sm">
              <label className="flex gap-2"><input type="checkbox" name="autopilot" defaultChecked={m.autopilot} className="h-5 w-5" /> <span><b>Autopilot</b> — runs everything by itself every ~10 minutes (needs the schedule from the README).</span></label>
              <label className="flex gap-2"><input type="checkbox" name="auto_approve" defaultChecked={m.auto_approve} className="h-5 w-5" /> <span><b>Auto-approve</b> — emails skip the Review Queue. Recommended only after you reviewed ~20.</span></label>
              <label className="flex gap-2"><input type="checkbox" name="paused" defaultChecked={m.paused} className="h-5 w-5" /> <span><b>Paused</b> — no sending in this market.</span></label>
            </div>
          </ActionForm>
        </Card>
      ))}
    </div>
  );
}
