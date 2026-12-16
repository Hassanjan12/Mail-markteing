import type { SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
import { emailDomain, inSendWindow, isSuppressed, loadMarkets, loadSettings, mailboxFor, suppress, type Mailbox, type Market } from "@/lib/config";

export type OutMessage = {
  from: string;
  to: string;
  replyTo: string;
  subject: string;
  text: string;
  messageId: string;
  inReplyTo?: string;
  references?: string;
  headers: Record<string, string>;
};
export type Transport = { sendMail(msg: OutMessage): Promise<unknown> };
export type TransportFactory = (mb: Mailbox) => Transport;

export const smtpTransport: TransportFactory = (mb) =>
  nodemailer.createTransport({
    host: mb.smtp.host,
    port: mb.smtp.port,
    secure: mb.smtp.port === 465,
    auth: { user: mb.smtp.user, pass: mb.smtp.pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  }) as unknown as Transport;

export const MAX_OUTBOUND_PER_BUSINESS = 2;
const PER_RUN_PER_MARKET = 2; // spreads sending through the day instead of bursts

export type SendCounts = { sent: number; dryRun: number; blocked: number; failed: number; bounced: number; notes: string[] };

const dayAgo = (now: Date) => new Date(now.getTime() - 24 * 3600_000).toISOString();

/** Emails (real + test) sent for a market in the last 24 hours. */
export async function sentLast24h(supabase: SupabaseClient, marketId: string, now = new Date()) {
  const since = dayAgo(now);
  const [real, test] = await Promise.all([
    supabase.from("emails").select("id, leads!inner(market_id)", { count: "exact", head: true }).eq("leads.market_id", marketId).gte("sent_at", since).neq("kind", "inbound"),
    supabase.from("emails").select("id, leads!inner(market_id)", { count: "exact", head: true }).eq("leads.market_id", marketId).gte("dry_run_sent_at", since),
  ]);
  return (real.count ?? 0) + (test.count ?? 0);
}

/** Safety brake: pause a market when too many emails bounce (more than 5%). */
export async function checkBounceBrake(supabase: SupabaseClient, market: Market, now = new Date()): Promise<string | null> {
  const since = new Date(now.getTime() - 30 * 24 * 3600_000).toISOString();
  const [{ count: sent }, { count: bounced }] = await Promise.all([
    supabase.from("emails").select("id, leads!inner(market_id)", { count: "exact", head: true }).eq("leads.market_id", market.id).gte("sent_at", since).in("kind", ["initial", "followup"]),
    supabase.from("leads").select("id", { count: "exact", head: true }).eq("market_id", market.id).eq("status", "bounced").gte("updated_at", since),
  ]);
  const s = sent ?? 0, b = bounced ?? 0;
  const tooMany = s >= 10 ? b / s > 0.05 : b >= 2;
  if (!tooMany || market.paused) return null;
  const reason = `Safety brake: ${b} bounce(s) out of ${s} emails in 30 days (limit 5%). Check your email list and mailbox, then resume.`;
  await supabase.from("markets").update({ paused: true, paused_reason: reason }).eq("id", market.id);
  return reason;
}

export async function pauseMarket(supabase: SupabaseClient, marketId: string, reason: string) {
  await supabase.from("markets").update({ paused: true, paused_reason: reason }).eq("id", marketId);
}

function isRecipientRejection(e: unknown): boolean {
  const err = e as { responseCode?: number; message?: string };
  return (err.responseCode ?? 0) >= 550 && (err.responseCode ?? 0) <= 553 && /user|mailbox|recipient|address|exist|unknown/i.test(err.message ?? "");
}

type Row = {
  id: string;
  kind: "initial" | "followup";
  subject: string;
  body: string;
  in_reply_to: string | null;
  references_header: string | null;
  send_attempts: number;
  lead_id: string;
  leads: { id: string; email: string | null; status: string; market_id: string; business_name: string };
};

/**
 * Sends approved emails, a few at a time, only inside each market's hours and daily limit.
 * Every send re-checks: opt-out list, lead status, and the 2-emails-per-business maximum.
 * With dry run ON, emails go to your test address (or nowhere) and businesses are never contacted.
 */
export async function runSending(
  supabase: SupabaseClient,
  opts: { marketIds?: string[]; transport?: TransportFactory; now?: Date; env?: NodeJS.ProcessEnv; ignoreWindow?: boolean } = {},
): Promise<SendCounts> {
  const now = opts.now ?? new Date();
  const settings = await loadSettings(supabase);
  const markets = await loadMarkets(supabase, opts.marketIds);
  const makeTransport = opts.transport ?? smtpTransport;
  const counts: SendCounts = { sent: 0, dryRun: 0, blocked: 0, failed: 0, bounced: 0, notes: [] };

  for (const market of markets) {
    if (!market.active) continue;
    if (market.paused) { counts.notes.push(`${market.code}: paused (${market.paused_reason ?? "by you"})`); continue; }
    if (!opts.ignoreWindow && !inSendWindow(market, now)) { counts.notes.push(`${market.code}: outside sending hours`); continue; }
    const mb = mailboxFor(market.code, opts.env);
    if (!mb && !settings.dry_run) { counts.notes.push(`${market.code}: no mailbox set up (MAIL_${market.code}_* in Vercel)`); continue; }

    const used = await sentLast24h(supabase, market.id, now);
    const room = Math.min(PER_RUN_PER_MARKET, market.daily_send_limit - used);
    if (room <= 0) { counts.notes.push(`${market.code}: daily limit reached (${market.daily_send_limit})`); continue; }

    let q = supabase
      .from("emails")
      .select("id, kind, subject, body, in_reply_to, references_header, send_attempts, lead_id, leads!inner(id, email, status, market_id, business_name)")
      .eq("approval_state", "approved")
      .in("kind", ["initial", "followup"])
      .eq("leads.market_id", market.id)
      .lt("send_attempts", 3)
      .order("created_at", { ascending: true })
      .limit(room * 3);
    if (settings.dry_run) q = q.is("dry_run_sent_at", null);
    const { data, error } = await q;
    if (error) throw new Error(error.message);

    let sentHere = 0;
    const transport = mb ? makeTransport(mb) : null;
    for (const row of (data ?? []) as unknown as Row[]) {
      if (sentHere >= room) break;
      const lead = row.leads;
      const block = async (why: string) => {
        await supabase.from("emails").update({ approval_state: "skipped", error: why }).eq("id", row.id);
        await supabase.from("activity_log").insert({ lead_id: lead.id, action: "send_blocked", details: { reason: why } });
        counts.blocked++;
      };

      // --- Guardrails, checked again right before every send ---
      if (!lead.email) { await block("no email address"); continue; }
      if (await isSuppressed(supabase, lead.email)) {
        await supabase.from("leads").update({ status: "opted_out" }).eq("id", lead.id);
        await block("on the opt-out list");
        continue;
      }
      const okStatus = row.kind === "initial" ? ["approved", "draft_ready"] : ["sent"];
      if (!okStatus.includes(lead.status)) { await block(`lead status is "${lead.status}"`); continue; }
      const { count: already } = await supabase.from("emails").select("id", { count: "exact", head: true }).eq("lead_id", lead.id).not("sent_at", "is", null).neq("kind", "inbound");
      if ((already ?? 0) >= MAX_OUTBOUND_PER_BUSINESS) { await block("maximum of 2 emails per business reached"); continue; }
      if (row.kind === "followup") {
        const { count: replies } = await supabase.from("emails").select("id", { count: "exact", head: true }).eq("lead_id", lead.id).eq("kind", "inbound");
        if ((replies ?? 0) > 0) { await block("they replied, so no reminder"); continue; }
      }

      const fromAddr = mb?.from ?? "dry-run@example.invalid";
      const domain = emailDomain(fromAddr) ?? "localhost";
      const messageId = `<${randomUUID()}@${domain}>`;
      const msg: OutMessage = {
        from: settings.sender_name ? `"${settings.sender_name.replace(/"/g, "")}" <${fromAddr}>` : fromAddr,
        to: lead.email,
        replyTo: fromAddr,
        subject: row.subject,
        text: row.body,
        messageId,
        ...(row.in_reply_to ? { inReplyTo: row.in_reply_to, references: row.references_header ?? row.in_reply_to } : {}),
        headers: { "List-Unsubscribe": `<mailto:${fromAddr}?subject=STOP>` },
      };

      if (settings.dry_run) {
        // Never contacts the business. Sends a preview to your test address if both are set up.
        let note = "dry run: recorded only";
        if (transport && settings.test_email) {
          try {
            await transport.sendMail({ ...msg, to: settings.test_email, subject: `[TEST → ${lead.email}] ${msg.subject}` });
            note = `dry run: preview sent to ${settings.test_email}`;
          } catch (e) {
            note = `dry run: preview failed (${e instanceof Error ? e.message : String(e)})`;
          }
        }
        await supabase.from("emails").update({ dry_run_sent_at: now.toISOString(), error: null }).eq("id", row.id);
        await supabase.from("activity_log").insert({ lead_id: lead.id, action: "dry_run_send", details: { note, kind: row.kind } });
        counts.dryRun++;
        sentHere++;
        continue;
      }

      try {
        await transport!.sendMail(msg);
      } catch (e) {
        const m = e instanceof Error ? e.message : String(e);
        if (isRecipientRejection(e)) {
          await supabase.from("emails").update({ approval_state: "skipped", error: `bounced: ${m}`, send_attempts: row.send_attempts + 1 }).eq("id", row.id);
          await supabase.from("leads").update({ status: "bounced" }).eq("id", lead.id);
          await suppress(supabase, lead.email, "bounced");
          counts.bounced++;
        } else {
          await supabase.from("emails").update({ error: m, send_attempts: row.send_attempts + 1 }).eq("id", row.id);
          counts.failed++;
          counts.notes.push(`${market.code}: send failed: ${m}`);
          break; // mailbox problem: stop this market for now
        }
        continue;
      }
      const iso = now.toISOString();
      await supabase.from("emails").update({ approval_state: "sent", sent_at: iso, message_id: messageId, to_email: lead.email, from_email: fromAddr, error: null }).eq("id", row.id);
      await supabase
        .from("leads")
        .update(row.kind === "initial" ? { status: "sent", first_sent_at: iso } : { status: "followup_sent", followup_sent_at: iso })
        .eq("id", lead.id);
      await supabase.from("activity_log").insert({ lead_id: lead.id, action: "sent", details: { kind: row.kind, to: lead.email } });
      counts.sent++;
      sentHere++;
    }
    const brake = await checkBounceBrake(supabase, market, now);
    if (brake) counts.notes.push(`${market.code}: ${brake}`);
  }
  return counts;
}

/** Sends a short notice to you (the owner), e.g. for an interested reply or the daily summary. */
export async function notifyOwner(subject: string, text: string, to: string | null, opts: { transport?: TransportFactory; env?: NodeJS.ProcessEnv } = {}) {
  if (!to) return false;
  const mb = mailboxFor("RO", opts.env) ?? mailboxFor("LB", opts.env);
  if (!mb) return false;
  const domain = emailDomain(mb.from) ?? "localhost";
  await (opts.transport ?? smtpTransport)(mb).sendMail({ from: mb.from, to, replyTo: mb.from, subject, text, messageId: `<${randomUUID()}@${domain}>`, headers: {} });
  return true;
}
